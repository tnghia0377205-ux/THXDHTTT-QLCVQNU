const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const ExcelJS = require('exceljs');
const PDFDocument = require('pdfkit');
const { z } = require('zod');

const db = require('../config/db');
const { authenticate } = require('../middleware/auth');
const { canAccessDocument } = require('../middleware/rbac');
const { validateBody } = require('../middleware/validate');
const { logAudit } = require('../services/auditService');
const { notifyUsers } = require('../services/notificationService');
const { validateTransition, DOC_STATUS_LABELS } = require('../services/stateMachine');
const { ALLOWED_EXTENSIONS, ALLOWED_MIMES, scanFileBuffer, sha256File, getStorageDir } = require('../services/fileSecurityService');
const { detectDuplicates, summarizeTextLocal, suggestUnitLocal } = require('../services/aiHelperService');
const { signDocumentCryptographically, verifyDocumentSignature } = require('../services/digitalSignatureService');

const router = express.Router();
router.use(authenticate);

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, getStorageDir()),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      cb(null, `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${ext}`);
    },
  }),
  limits: { fileSize: Number(process.env.UPLOAD_MAX_MB || 15) * 1024 * 1024, files: 5 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(ext) || !ALLOWED_MIMES.has(file.mimetype)) {
      return cb(new Error('Định dạng tệp không được hỗ trợ. Chỉ chấp nhận PDF, Word, Excel, PowerPoint, PNG, JPG.'));
    }
    cb(null, true);
  },
});

function buildScopeFilter(user) {
  if (user.roleCode === 'LANH_DAO') return '1 = 1';
  if (user.roleCode === 'VAN_THU') {
    return `(d.Confidentiality IN ('THUONG', 'MAT') OR (d.Confidentiality = 'TOI_MAT' AND (d.DepartmentId = @scopeDeptId OR d.CreatedBy = @scopeUserId)) OR EXISTS (SELECT 1 FROM dbo.DocumentProcessing dp WHERE dp.DocumentId = d.DocumentId AND dp.AssignedToUserId = @scopeUserId))`;
  }
  if (user.roleCode === 'ADMIN') {
    return `(d.Confidentiality = 'THUONG' OR d.CreatedBy = @scopeUserId OR EXISTS (SELECT 1 FROM dbo.DocumentProcessing dp WHERE dp.DocumentId = d.DocumentId AND dp.AssignedToUserId = @scopeUserId))`;
  }
  return `(
    d.CreatedBy = @scopeUserId
    OR EXISTS (SELECT 1 FROM dbo.DocumentProcessing dp WHERE dp.DocumentId = d.DocumentId AND dp.AssignedToUserId = @scopeUserId)
    OR (d.Confidentiality = 'THUONG' AND (d.DepartmentId = @scopeDeptId OR d.AssignedUnitId = @scopeDeptId OR (d.Direction = 'OUTGOING' AND d.Status IN ('DA_PHAT_HANH', 'LUU_TRU'))))
  )`;
}

// Cấp số nguyên tử trong Transaction (Section II.7)
async function allocateAtomicNumber(tx, direction) {
  const year = new Date().getFullYear();
  const seqKey = `${direction}_${year}`;
  const prefixDefault = direction === 'INCOMING' ? `ĐẾN-${year}/` : '/QNU-HCTH';

  const existingSeq = await tx.query(`SELECT SequenceKey FROM dbo.DocumentSequences WHERE SequenceKey = @k`, { k: seqKey });
  if (existingSeq.recordset.length === 0) {
    try {
      await tx.query(
        `INSERT INTO dbo.DocumentSequences (SequenceKey, Prefix, LastValue) VALUES (@k, @p, 0)`,
        { k: seqKey, p: prefixDefault }
      );
    } catch (_) {
      // Bỏ qua nếu luồng đồng thời vừa chèn SequenceKey cùng lúc
    }
  }
  const res = await tx.query(
    `UPDATE dbo.DocumentSequences WITH (UPDLOCK, ROWLOCK)
     SET LastValue = LastValue + 1, UpdatedAt = SYSDATETIME()
     OUTPUT INSERTED.LastValue, INSERTED.Prefix
     WHERE SequenceKey = @k`,
    { k: seqKey }
  );
  const { LastValue, Prefix } = res.recordset[0];
  const seqStr = String(LastValue).padStart(3, '0');
  return direction === 'INCOMING' ? `${Prefix}${seqStr}` : `${seqStr}${Prefix}`;
}

// GET /api/documents/flow-summary (Thống kê số lượng từng bước luồng văn bản đến / đi)
router.get('/flow-summary', async (req, res, next) => {
  try {
    const direction = req.query.direction === 'OUTGOING' ? 'OUTGOING' : 'INCOMING';
    const scopeSql = buildScopeFilter(req.user);
    const [countsRes, hubRes] = await Promise.all([
      db.query(
        `SELECT d.Status, COUNT(*) AS Cnt
         FROM dbo.Documents d
         WHERE d.IsDeleted = 0 AND d.Direction = @dir AND (${scopeSql})
         GROUP BY d.Status`,
        { dir: direction, scopeUserId: req.user.userId, scopeDeptId: req.user.departmentId || 0 }
      ),
      db.query(`SELECT TOP 1 DepartmentId, Code, Name, RoleDescription FROM dbo.Departments WHERE IsCentralDocHub = 1 AND IsActive = 1`),
    ]);
    const statusCounts = Object.fromEntries((countsRes.recordset || []).map((r) => [r.Status, Number(r.Cnt)]));
    res.json({ direction, statusCounts, centralHub: hubRes.recordset[0] || null });
  } catch (err) {
    next(err);
  }
});

// GET /api/documents/templates (Mẫu văn bản hành chính)
router.get('/templates', async (_req, res, next) => {
  try {
    const r = await db.query(`SELECT * FROM dbo.DocumentTemplates WHERE IsActive = 1 ORDER BY TemplateId ASC`);
    res.json({ templates: r.recordset });
  } catch (err) {
    next(err);
  }
});

// GET /api/documents/suggest-number (Xem trước số dự kiến từ DocumentSequences)
router.get('/suggest-number', async (req, res, next) => {
  try {
    const direction = req.query.direction === 'OUTGOING' ? 'OUTGOING' : 'INCOMING';
    const year = new Date().getFullYear();
    const seqKey = `${direction}_${year}`;
    const r = await db.query(`SELECT LastValue, Prefix FROM dbo.DocumentSequences WHERE SequenceKey = @k`, { k: seqKey });
    const nextVal = String(Number(r.recordset[0]?.LastValue || 0) + 1).padStart(3, '0');
    const prefix = r.recordset[0]?.Prefix || (direction === 'INCOMING' ? `ĐẾN-${year}/` : '/QNU-HCTH');
    if (direction === 'INCOMING') {
      return res.json({ suggestedIncomingNumber: `${prefix}${nextVal}` });
    }
    return res.json({ suggestedDocumentNumber: `${nextVal}${prefix}` });
  } catch (err) {
    next(err);
  }
});

// POST /api/documents/check-duplicate
router.post('/check-duplicate', async (req, res, next) => {
  try {
    const { title, documentNumber } = req.body || {};
    const matches = await detectDuplicates(title, documentNumber);
    res.json({ duplicates: matches });
  } catch (err) {
    next(err);
  }
});

// GET /api/documents
router.get('/', async (req, res, next) => {
  try {
    const direction = req.query.direction || null;
    const status = req.query.status || null;
    const urgency = req.query.urgency || null;
    const confidentiality = req.query.confidentiality || null;
    const departmentId = req.query.departmentId ? Number(req.query.departmentId) : null;
    const year = req.query.year ? Number(req.query.year) : null;
    const fromDate = req.query.fromDate || null;
    const toDate = req.query.toDate || null;
    const assigneeId = req.query.assigneeId ? Number(req.query.assigneeId) : null;
    const search = req.query.search ? `%${String(req.query.search).trim()}%` : null;
    const page = Math.max(1, Number(req.query.page || 1));
    const pageSize = Math.min(100, Math.max(5, Number(req.query.pageSize || 15)));
    const offset = (page - 1) * pageSize;

    const scopeSql = buildScopeFilter(req.user);
    const params = {
      direction,
      status,
      urgency,
      confidentiality,
      departmentId,
      year,
      fromDate,
      toDate,
      assigneeId,
      search,
      offset,
      pageSize,
      scopeUserId: req.user.userId,
      scopeDeptId: req.user.departmentId || 0,
    };

    const whereClause = `
      d.IsDeleted = 0
      AND (${scopeSql})
      AND (@direction IS NULL OR d.Direction = @direction)
      AND (@status IS NULL OR d.Status = @status)
      AND (@urgency IS NULL OR d.Urgency = @urgency)
      AND (@confidentiality IS NULL OR d.Confidentiality = @confidentiality)
      AND (@departmentId IS NULL OR d.DepartmentId = @departmentId OR d.AssignedUnitId = @departmentId)
      AND (@year IS NULL OR YEAR(COALESCE(d.IssueDate, d.ReceivedDate, d.CreatedAt)) = @year)
      AND (@fromDate IS NULL OR COALESCE(d.IssueDate, d.ReceivedDate, CAST(d.CreatedAt AS DATE)) >= @fromDate)
      AND (@toDate IS NULL OR COALESCE(d.IssueDate, d.ReceivedDate, CAST(d.CreatedAt AS DATE)) <= @toDate)
      AND (@assigneeId IS NULL OR EXISTS (SELECT 1 FROM dbo.DocumentProcessing dp2 WHERE dp2.DocumentId = d.DocumentId AND dp2.AssignedToUserId = @assigneeId))
      AND (@search IS NULL OR d.Title LIKE @search OR d.DocumentNumber LIKE @search OR d.IncomingNumber LIKE @search OR d.IssuingOrg LIKE @search OR d.SignerName LIKE @search OR d.ContentSummary LIKE @search OR d.AiSummary LIKE @search OR EXISTS (SELECT 1 FROM dbo.DocumentAttachments da WHERE da.DocumentId = d.DocumentId AND da.IsDeleted = 0 AND da.OriginalName LIKE @search))
    `;

    const listRes = await db.query(
      `SELECT d.*,
              dept.Name AS DepartmentName,
              unit.Name AS AssignedUnitName,
              cu.FullName AS CreatedByName,
              (SELECT COUNT(*) FROM dbo.DocumentAttachments a WHERE a.DocumentId = d.DocumentId AND a.IsDeleted = 0) AS AttachmentCount,
              (SELECT COUNT(*) FROM dbo.DocumentProcessing t WHERE t.DocumentId = d.DocumentId) AS TaskCount,
              (SELECT COUNT(*) FROM dbo.DocumentSignatures s WHERE s.DocumentId = d.DocumentId) AS SignatureCount
       FROM dbo.Documents d
       LEFT JOIN dbo.Departments dept ON dept.DepartmentId = d.DepartmentId
       LEFT JOIN dbo.Departments unit ON unit.DepartmentId = d.AssignedUnitId
       LEFT JOIN dbo.Users cu ON cu.UserId = d.CreatedBy
       WHERE ${whereClause}
       ORDER BY d.UpdatedAt DESC, d.DocumentId DESC
       OFFSET @offset ROWS FETCH NEXT @pageSize ROWS ONLY`,
      params
    );

    const countRes = await db.query(`SELECT COUNT(*) AS Total FROM dbo.Documents d WHERE ${whereClause}`, params);

    res.json({
      documents: listRes.recordset,
      total: Number(countRes.recordset[0]?.Total || 0),
      page,
      pageSize,
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/documents/export/excel
router.get('/export/excel', async (req, res, next) => {
  try {
    const direction = req.query.direction || null;
    const scopeSql = buildScopeFilter(req.user);
    const r = await db.query(
      `SELECT d.DocumentId, d.Direction, d.IncomingNumber, d.DocumentNumber, d.Title, d.DocumentType,
              d.IssuingOrg, d.SignerName, d.IssueDate, d.ReceivedDate, d.Confidentiality, d.Urgency, d.Status,
              dept.Name AS DepartmentName
       FROM dbo.Documents d
       LEFT JOIN dbo.Departments dept ON dept.DepartmentId = d.DepartmentId
       WHERE d.IsDeleted = 0 AND (${scopeSql}) AND (@direction IS NULL OR d.Direction = @direction)
       ORDER BY d.DocumentId DESC`,
      { direction, scopeUserId: req.user.userId, scopeDeptId: req.user.departmentId || 0 }
    );

    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Sổ Công Văn QNU');
    ws.columns = [
      { header: 'ID', key: 'DocumentId', width: 8 },
      { header: 'Loại', key: 'Direction', width: 12 },
      { header: 'Số đến', key: 'IncomingNumber', width: 16 },
      { header: 'Số hiệu', key: 'DocumentNumber', width: 20 },
      { header: 'Trích yếu nội dung', key: 'Title', width: 45 },
      { header: 'Cơ quan ban hành', key: 'IssuingOrg', width: 28 },
      { header: 'Người ký', key: 'SignerName', width: 22 },
      { header: 'Độ khẩn', key: 'Urgency', width: 14 },
      { header: 'Độ mật', key: 'Confidentiality', width: 12 },
      { header: 'Trạng thái', key: 'StatusLabel', width: 22 },
      { header: 'Đơn vị', key: 'DepartmentName', width: 26 },
    ];
    ws.getRow(1).font = { bold: true };
    r.recordset.forEach((row) =>
      ws.addRow({ ...row, StatusLabel: DOC_STATUS_LABELS[row.Status] || row.Status })
    );

    await logAudit({
      req,
      action: 'EXPORT_EXCEL',
      entityType: 'DOCUMENT_REGISTER',
      details: `Xuất sổ công văn Excel (${direction || 'ALL'}, ${r.recordset.length} bản ghi)`,
    });

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="SoCongVanQNU_${Date.now()}.xlsx"`);
    await wb.xlsx.write(res);
    res.end();
  } catch (err) {
    next(err);
  }
});

// GET /api/documents/export/pdf (Hỗ trợ font Unicode tiếng Việt từ hệ điều hành)
router.get('/export/pdf', async (req, res, next) => {
  try {
    const direction = req.query.direction || null;
    const scopeSql = buildScopeFilter(req.user);
    const r = await db.query(
      `SELECT d.DocumentId, d.Direction, d.IncomingNumber, d.DocumentNumber, d.Title, d.IssuingOrg, d.Status, d.Urgency
       FROM dbo.Documents d
       WHERE d.IsDeleted = 0 AND (${scopeSql}) AND (@direction IS NULL OR d.Direction = @direction)
       ORDER BY d.DocumentId DESC`,
      { direction, scopeUserId: req.user.userId, scopeDeptId: req.user.departmentId || 0 }
    );

    await logAudit({
      req,
      action: 'EXPORT_PDF',
      entityType: 'DOCUMENT_REGISTER',
      details: `Xuất báo cáo sổ công văn PDF (${direction || 'ALL'}, ${r.recordset.length} bản ghi)`,
    });

    const doc = new PDFDocument({ margin: 40, size: 'A4' });
    const fontCandidates = ['C:\\Windows\\Fonts\\arial.ttf', 'C:\\Windows\\Fonts\\segoeui.ttf', 'C:\\Windows\\Fonts\\tahoma.ttf'];
    const unicodeFont = fontCandidates.find((p) => fs.existsSync(p));
    if (unicodeFont) doc.font(unicodeFont);

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="BaoCaoCongVanQNU_${Date.now()}.pdf"`);
    doc.pipe(res);

    doc.fontSize(14).text('TRƯỜNG ĐẠI HỌC QUY NHƠN — HỆ THỐNG CÔNG VĂN SỐ QNU', { align: 'center' });
    doc.moveDown(0.3);
    doc.fontSize(10.5).text(
      `Báo cáo sổ công văn (${direction || 'TẤT CẢ'}) · Ngày xuất: ${new Date().toLocaleDateString('vi-VN')} · Tổng số: ${r.recordset.length} văn bản`,
      { align: 'center' }
    );
    doc.moveDown(1);

    r.recordset.forEach((item, idx) => {
      const label = DOC_STATUS_LABELS[item.Status] || item.Status;
      doc
        .fontSize(10)
        .text(`${idx + 1}. [${item.Direction === 'INCOMING' ? 'ĐẾN' : 'ĐI'}] ${item.DocumentNumber || item.IncomingNumber || '#' + item.DocumentId} | ${label}`)
        .fontSize(9)
        .text(`   Trích yếu: ${item.Title}`)
        .text(`   Cơ quan: ${item.IssuingOrg || 'Trường Đại học Quy Nhơn'} | Độ khẩn: ${item.Urgency}`)
        .moveDown(0.45);
    });
    doc.end();
  } catch (err) {
    next(err);
  }
});

// GET /api/documents/:id
router.get('/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const docRes = await db.query(
      `SELECT d.*, dept.Name AS DepartmentName, unit.Name AS AssignedUnitName,
              cu.FullName AS CreatedByName, au.FullName AS ApprovedByName,
              su.FullName AS SignedByName, pu.FullName AS PublishedByName
       FROM dbo.Documents d
       LEFT JOIN dbo.Departments dept ON dept.DepartmentId = d.DepartmentId
       LEFT JOIN dbo.Departments unit ON unit.DepartmentId = d.AssignedUnitId
       LEFT JOIN dbo.Users cu ON cu.UserId = d.CreatedBy
       LEFT JOIN dbo.Users au ON au.UserId = d.ApprovedBy
       LEFT JOIN dbo.Users su ON su.UserId = d.SignedBy
       LEFT JOIN dbo.Users pu ON pu.UserId = d.PublishedBy
       WHERE d.DocumentId = @id`,
      { id }
    );
    const doc = docRes.recordset[0];
    if (!doc) return res.status(404).json({ message: 'Không tìm thấy công văn.' });

    const allowed = await canAccessDocument(req.user, doc);
    if (!allowed) {
      await logAudit({
        req,
        action: 'UNAUTHORIZED_DOC_ACCESS',
        entityType: 'DOCUMENT',
        entityId: `#${id}`,
        details: `Truy cập trái phép công văn #${id} (Độ mật: ${doc.Confidentiality})`,
        result: 'FAILED',
        severity: 'CRITICAL',
      });
      return res.status(403).json({ message: 'Bạn không có quyền xem công văn này theo chính sách phân quyền/độ mật.' });
    }

    const [attachments, versions, tasks, approvals, signatures, recipients, history] = await Promise.all([
      db.query(
        `SELECT a.*, u.FullName AS UploadedByName FROM dbo.DocumentAttachments a
         LEFT JOIN dbo.Users u ON u.UserId = a.UploadedBy
         WHERE a.DocumentId = @id AND a.IsDeleted = 0 ORDER BY a.UploadedAt DESC`,
        { id }
      ),
      db.query(
        `SELECT v.*, u.FullName AS CreatedByName FROM dbo.DocumentVersions v
         LEFT JOIN dbo.Users u ON u.UserId = v.CreatedBy
         WHERE v.DocumentId = @id ORDER BY v.VersionNumber DESC`,
        { id }
      ),
      db.query(
        `SELECT t.*, au.FullName AS AssignedToName, au.Position AS AssignedToPosition,
                ab.FullName AS AssignedByName, d.Name AS AssignedUnitName
         FROM dbo.DocumentProcessing t
         JOIN dbo.Users au ON au.UserId = t.AssignedToUserId
         JOIN dbo.Users ab ON ab.UserId = t.AssignedByUserId
         LEFT JOIN dbo.Departments d ON d.DepartmentId = au.DepartmentId
         WHERE t.DocumentId = @id ORDER BY t.CreatedAt DESC`,
        { id }
      ),
      db.query(
        `SELECT ap.*, u.FullName AS ApproverName FROM dbo.DocumentApprovals ap
         JOIN dbo.Users u ON u.UserId = ap.ApproverUserId
         WHERE ap.DocumentId = @id ORDER BY ap.CreatedAt DESC`,
        { id }
      ),
      db.query(
        `SELECT s.*, u.FullName AS SignerName, u.Position AS SignerPosition FROM dbo.DocumentSignatures s
         JOIN dbo.Users u ON u.UserId = s.SignerUserId
         WHERE s.DocumentId = @id ORDER BY s.SignedAt DESC`,
        { id }
      ),
      db.query(
        `SELECT r.*, d.Name AS DepartmentName, cu.FullName AS ConfirmedByName
         FROM dbo.DocumentRecipients r
         LEFT JOIN dbo.Departments d ON d.DepartmentId = r.DepartmentId
         LEFT JOIN dbo.Users cu ON cu.UserId = r.ConfirmedBy
         WHERE r.DocumentId = @id`,
        { id }
      ),
      db.query(
        `SELECT h.*, u.FullName AS ChangedByName, u.RoleCode AS ChangedByRole
         FROM dbo.DocumentStatusHistory h
         JOIN dbo.Users u ON u.UserId = h.ChangedBy
         WHERE h.DocumentId = @id ORDER BY h.ChangedAt DESC`,
        { id }
      ),
    ]);

    res.json({
      document: doc,
      attachments: attachments.recordset,
      versions: versions.recordset,
      tasks: tasks.recordset,
      approvals: approvals.recordset,
      signatures: signatures.recordset,
      recipients: recipients.recordset,
      history: history.recordset,
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/documents/:id/verify-signatures (Kiểm chứng chữ ký số RSA-SHA256)
router.get('/:id/verify-signatures', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const docRes = await db.query(`SELECT * FROM dbo.Documents WHERE DocumentId = @id`, { id });
    const doc = docRes.recordset[0];
    if (!doc || !(await canAccessDocument(req.user, doc))) {
      return res.status(403).json({ message: 'Không có quyền kiểm chứng công văn này.' });
    }
    const [sigRes, attRes] = await Promise.all([
      db.query(`SELECT * FROM dbo.DocumentSignatures WHERE DocumentId = @id`, { id }),
      db.query(`SELECT AttachmentId, Sha256Hash FROM dbo.DocumentAttachments WHERE DocumentId = @id AND IsDeleted = 0`, { id }),
    ]);

    const results = sigRes.recordset.map((sig) => ({
      signatureId: sig.SignatureId,
      certificateSerial: sig.CertificateSerial,
      algorithm: sig.Algorithm || 'RSA-SHA256',
      signedAt: sig.SignedAt,
      ...verifyDocumentSignature({
        doc,
        versionNumber: sig.VersionNumber || 1,
        attachments: attRes.recordset,
        signatureRecord: sig,
      }),
    }));
    res.json({ verifications: results });
  } catch (err) {
    next(err);
  }
});

const docSchema = z.object({
  direction: z.enum(['INCOMING', 'OUTGOING']),
  incomingNumber: z.string().trim().max(50).optional().nullable(),
  documentNumber: z.string().trim().max(80).optional().nullable(),
  title: z.string().trim().min(5, 'Trích yếu nội dung tối thiểu 5 ký tự').max(500),
  contentSummary: z.string().trim().max(8000).optional().nullable(),
  documentType: z.string().trim().min(2).max(80).default('Công văn'),
  categoryField: z.string().trim().max(120).optional().nullable(),
  issuingOrg: z.string().trim().max(250).optional().nullable(),
  signerName: z.string().trim().max(150).optional().nullable(),
  issueDate: z.string().optional().nullable(),
  receivedDate: z.string().optional().nullable(),
  dueDate: z.string().optional().nullable(),
  confidentiality: z.enum(['THUONG', 'MAT', 'TOI_MAT', 'TUYET_MAT']).default('THUONG'),
  urgency: z.enum(['THUONG', 'KHAN', 'THUONG_KHAN', 'HOA_TOC']).default('THUONG'),
  approvalLevelRequired: z.coerce.number().int().min(1).max(3).default(1),
  departmentId: z.coerce.number().int().positive().optional().nullable(),
  assignedUnitId: z.coerce.number().int().positive().optional().nullable(),
  recipientDepartmentIds: z.array(z.coerce.number().int().positive()).optional(),
  changeNote: z.string().trim().max(300).optional(),
});

// POST /api/documents
router.post('/', validateBody(docSchema), async (req, res, next) => {
  try {
    const d = req.validatedBody;
    if (d.direction === 'INCOMING' && req.user.roleCode !== 'VAN_THU') {
      return res.status(403).json({ message: 'Theo ma trận phân quyền, chỉ Văn thư được tiếp nhận và đăng ký văn bản đến.' });
    }

    const initialStatus = d.direction === 'INCOMING' ? 'CHO_TIEP_NHAN' : 'DU_THAO';
    const aiSummary = d.confidentiality === 'THUONG' ? summarizeTextLocal(d.title, d.contentSummary) : null;
    const aiUnit = d.confidentiality === 'THUONG' ? suggestUnitLocal(d.title, d.contentSummary).name : null;

    const created = await db.transaction(async (tx) => {
      let incomingNum = d.incomingNumber || null;
      if (d.direction === 'INCOMING' && !incomingNum) {
        incomingNum = await allocateAtomicNumber(tx, 'INCOMING');
      }

      // Mặc định văn bản đến đi qua đơn vị đầu mối "Phòng Hành chính - Tổng hợp" nếu chưa chọn đơn vị
      let deptId = d.departmentId || null;
      if (!deptId && d.direction === 'INCOMING') {
        const hubRes = await tx.query(`SELECT TOP 1 DepartmentId FROM dbo.Departments WHERE IsCentralDocHub = 1 AND IsActive = 1`);
        deptId = hubRes.recordset[0]?.DepartmentId || req.user.departmentId || null;
      } else if (!deptId) {
        deptId = req.user.departmentId || null;
      }

      const ins = await tx.query(
        `INSERT INTO dbo.Documents (
           Direction, IncomingNumber, DocumentNumber, Title, ContentSummary, DocumentType, CategoryField,
           IssuingOrg, SignerName, IssueDate, ReceivedDate, DueDate,
           Confidentiality, Urgency, Status, ApprovalLevelRequired, DepartmentId, AssignedUnitId, CreatedBy,
           AiSummary, AiSuggestedUnit
         )
         OUTPUT INSERTED.*
         VALUES (
           @direction, @incomingNumber, @documentNumber, @title, @contentSummary, @documentType, @categoryField,
           @issuingOrg, @signerName, @issueDate, @receivedDate, @dueDate,
           @confidentiality, @urgency, @status, @appReq, @departmentId, @assignedUnitId, @createdBy,
           @aiSummary, @aiSuggestedUnit
         )`,
        {
          direction: d.direction,
          incomingNumber: incomingNum,
          documentNumber: d.documentNumber || null,
          title: d.title,
          contentSummary: d.contentSummary || null,
          documentType: d.documentType,
          categoryField: d.categoryField || null,
          issuingOrg: d.issuingOrg || (d.direction === 'OUTGOING' ? 'Trường Đại học Quy Nhơn' : null),
          signerName: d.signerName || null,
          issueDate: d.issueDate || null,
          receivedDate: d.receivedDate || (d.direction === 'INCOMING' ? new Date().toISOString().slice(0, 10) : null),
          dueDate: d.dueDate || null,
          confidentiality: d.confidentiality,
          urgency: d.urgency,
          status: initialStatus,
          appReq: d.approvalLevelRequired || 1,
          departmentId: deptId,
          assignedUnitId: d.assignedUnitId || null,
          createdBy: req.user.userId,
          aiSummary,
          aiSuggestedUnit: aiUnit,
        }
      );
      const doc = ins.recordset[0];

      await tx.query(
        `INSERT INTO dbo.DocumentVersions (DocumentId, VersionNumber, Title, ContentSummary, ChangeNote, CreatedBy)
         VALUES (@docId, 1, @title, @summary, N'Khởi tạo văn bản', @by)`,
        { docId: doc.DocumentId, title: doc.Title, summary: doc.ContentSummary, by: req.user.userId }
      );

      await tx.query(
        `INSERT INTO dbo.DocumentStatusHistory (DocumentId, FromStatus, ToStatus, ChangedBy, Note)
         VALUES (@docId, NULL, @status, @by, N'Tạo lập hồ sơ công văn')`,
        { docId: doc.DocumentId, status: initialStatus, by: req.user.userId }
      );

      if (Array.isArray(d.recipientDepartmentIds) && d.recipientDepartmentIds.length > 0) {
        for (const deptId of d.recipientDepartmentIds) {
          await tx.query(
            `INSERT INTO dbo.DocumentRecipients (DocumentId, DepartmentId, DeliveryStatus)
             VALUES (@docId, @deptId, 'CHO_PHAT_HANH')`,
            { docId: doc.DocumentId, deptId }
          );
        }
      }
      return doc;
    });

    await logAudit({
      req,
      action: d.direction === 'INCOMING' ? 'CREATE_INCOMING_DOC' : 'CREATE_OUTGOING_DRAFT',
      entityType: 'DOCUMENT',
      entityId: `#${created.DocumentId}`,
      details: `Tạo ${d.direction === 'INCOMING' ? 'văn bản đến' : 'dự thảo văn bản đi'}: ${created.Title}`,
      afterData: { DocumentNumber: created.DocumentNumber, IncomingNumber: created.IncomingNumber, Status: created.Status },
    });

    res.status(201).json({ message: 'Tạo công văn thành công.', document: created });
  } catch (err) {
    if (String(err.message).includes('UX_Documents_IncomingNumber')) {
      return res.status(409).json({ message: 'Số đến đã tồn tại trong hệ thống.' });
    }
    next(err);
  }
});

// PUT /api/documents/:id
router.put('/:id', validateBody(docSchema), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const d = req.validatedBody;
    const oldRes = await db.query(`SELECT * FROM dbo.Documents WHERE DocumentId = @id AND IsDeleted = 0`, { id });
    const oldDoc = oldRes.recordset[0];
    if (!oldDoc) return res.status(404).json({ message: 'Không tìm thấy công văn.' });

    const allowed = await canAccessDocument(req.user, oldDoc);
    if (!allowed || (req.user.roleCode === 'CHUYEN_VIEN' && oldDoc.CreatedBy !== req.user.userId)) {
      return res.status(403).json({ message: 'Bạn không có quyền chỉnh sửa công văn này.' });
    }

    // Khóa nội dung văn bản đã ký số / đã phát hành / đã lưu trữ (Section II.7)
    if (oldDoc.VersionLock || ['DA_KY', 'CHO_PHAT_HANH', 'DA_PHAT_HANH', 'LUU_TRU', 'THU_HOI'].includes(oldDoc.Status)) {
      return res.status(400).json({
        message: 'Văn bản đã ký số hoặc đã phát hành/lưu trữ đã bị khóa chỉnh sửa trực tiếp. Vui lòng tạo phiên bản dự thảo mới để trình phê duyệt lại.',
      });
    }

    await db.transaction(async (tx) => {
      await tx.query(
        `UPDATE dbo.Documents
         SET IncomingNumber = @incomingNumber, DocumentNumber = @documentNumber, Title = @title,
             ContentSummary = @contentSummary, DocumentType = @documentType, CategoryField = @categoryField,
             IssuingOrg = @issuingOrg, SignerName = @signerName, IssueDate = @issueDate, ReceivedDate = @receivedDate, DueDate = @dueDate,
             Confidentiality = @confidentiality, Urgency = @urgency, DepartmentId = @departmentId,
             AssignedUnitId = @assignedUnitId, CurrentApprovalLevel = 0, UpdatedAt = SYSDATETIME()
         WHERE DocumentId = @id`,
        {
          id,
          incomingNumber: d.incomingNumber || oldDoc.IncomingNumber,
          documentNumber: d.documentNumber || null,
          title: d.title,
          contentSummary: d.contentSummary || null,
          documentType: d.documentType,
          categoryField: d.categoryField || null,
          issuingOrg: d.issuingOrg || null,
          signerName: d.signerName || null,
          issueDate: d.issueDate || null,
          receivedDate: d.receivedDate || null,
          dueDate: d.dueDate || null,
          confidentiality: d.confidentiality,
          urgency: d.urgency,
          departmentId: d.departmentId || oldDoc.DepartmentId,
          assignedUnitId: d.assignedUnitId || null,
        }
      );

      const verRes = await tx.query(`SELECT ISNULL(MAX(VersionNumber), 0) AS maxV FROM dbo.DocumentVersions WHERE DocumentId = @id`, { id });
      const nextVer = Number(verRes.recordset[0].maxV) + 1;
      await tx.query(
        `INSERT INTO dbo.DocumentVersions (DocumentId, VersionNumber, Title, ContentSummary, ChangeNote, CreatedBy)
         VALUES (@id, @ver, @title, @summary, @note, @by)`,
        {
          id,
          ver: nextVer,
          title: d.title,
          summary: d.contentSummary || null,
          note: d.changeNote || `Cập nhật phiên bản v${nextVer}`,
          by: req.user.userId,
        }
      );

      if (Array.isArray(d.recipientDepartmentIds)) {
        await tx.query(`DELETE FROM dbo.DocumentRecipients WHERE DocumentId = @id AND DeliveryStatus = 'CHO_PHAT_HANH'`, { id });
        for (const deptId of d.recipientDepartmentIds) {
          const hit = await tx.query(
            `SELECT RecipientId FROM dbo.DocumentRecipients WHERE DocumentId = @id AND DepartmentId = @deptId`,
            { id, deptId }
          );
          if (hit.recordset.length === 0) {
            await tx.query(
              `INSERT INTO dbo.DocumentRecipients (DocumentId, DepartmentId, DeliveryStatus) VALUES (@id, @deptId, 'CHO_PHAT_HANH')`,
              { id, deptId }
            );
          }
        }
      }
    });

    await logAudit({
      req,
      action: 'UPDATE_DOCUMENT',
      entityType: 'DOCUMENT',
      entityId: `#${id}`,
      details: `Cập nhật thông tin công văn #${id}: ${d.title}`,
      beforeData: { Title: oldDoc.Title, DocumentNumber: oldDoc.DocumentNumber, Urgency: oldDoc.Urgency },
      afterData: { Title: d.title, DocumentNumber: d.documentNumber, Urgency: d.urgency },
    });

    res.json({ message: 'Cập nhật công văn và lưu phiên bản mới thành công.' });
  } catch (err) {
    next(err);
  }
});

// POST /api/documents/:id/create-revision (Tạo bản dự thảo mới thay thế văn bản đã ký/thu hồi)
router.post('/:id/create-revision', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const oldRes = await db.query(`SELECT * FROM dbo.Documents WHERE DocumentId = @id AND IsDeleted = 0`, { id });
    const oldDoc = oldRes.recordset[0];
    if (!oldDoc) return res.status(404).json({ message: 'Không tìm thấy công văn gốc.' });
    if (oldDoc.Direction !== 'OUTGOING') {
      return res.status(400).json({ message: 'Chỉ tạo bản dự thảo thay thế cho văn bản đi.' });
    }

    const created = await db.transaction(async (tx) => {
      const ins = await tx.query(
        `INSERT INTO dbo.Documents (
           Direction, Title, ContentSummary, DocumentType, CategoryField, IssuingOrg,
           Confidentiality, Urgency, Status, ApprovalLevelRequired, DepartmentId, CreatedBy
         )
         OUTPUT INSERTED.*
         VALUES (
           'OUTGOING', @title, @summary, @docType, @cat, @org,
           @conf, @urg, 'DU_THAO', @appReq, @deptId, @by
         )`,
        {
          title: `${oldDoc.Title} (Bản đính chính/thay thế)`,
          summary: oldDoc.ContentSummary,
          docType: oldDoc.DocumentType,
          cat: oldDoc.CategoryField,
          org: oldDoc.IssuingOrg,
          conf: oldDoc.Confidentiality,
          urg: oldDoc.Urgency,
          appReq: oldDoc.ApprovalLevelRequired || 1,
          deptId: oldDoc.DepartmentId,
          by: req.user.userId,
        }
      );
      const newDoc = ins.recordset[0];
      await tx.query(`UPDATE dbo.Documents SET ReplacedByDocumentId = @newId WHERE DocumentId = @oldId`, {
        newId: newDoc.DocumentId,
        oldId: id,
      });
      await tx.query(
        `INSERT INTO dbo.DocumentStatusHistory (DocumentId, FromStatus, ToStatus, ChangedBy, Note)
         VALUES (@newId, NULL, 'DU_THAO', @by, @note)`,
        { newId: newDoc.DocumentId, by: req.user.userId, note: `Tạo phiên bản thay thế công văn #${id}` }
      );
      return newDoc;
    });

    await logAudit({
      req,
      action: 'CREATE_DOCUMENT_REVISION',
      entityType: 'DOCUMENT',
      entityId: `#${created.DocumentId}`,
      details: `Tạo văn bản thay thế #${created.DocumentId} cho công văn #${id}`,
    });

    res.status(201).json({ message: 'Đã tạo bản dự thảo mới để trình phê duyệt lại.', document: created });
  } catch (err) {
    next(err);
  }
});

// POST /api/documents/:id/transition (State Machine tập trung)
router.post('/:id/transition', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const { toStatus, expectedStatus, note, officialDocumentNumber, archiveBoxCode, retentionYears, externalSignature, externalPublicKeyPem } = req.body || {};
    if (!toStatus) return res.status(400).json({ message: 'Thiếu trạng thái đích.' });

    const docRes = await db.query(`SELECT * FROM dbo.Documents WHERE DocumentId = @id AND IsDeleted = 0`, { id });
    const doc = docRes.recordset[0];
    if (!doc) return res.status(404).json({ message: 'Không tìm thấy công văn.' });

    // Kiểm soát xung đột cập nhật đồng thời
    if (expectedStatus && doc.Status !== expectedStatus) {
      return res.status(409).json({
        message: `Xung đột dữ liệu: Công văn vừa được người khác chuyển sang "${DOC_STATUS_LABELS[doc.Status] || doc.Status}". Vui lòng tải lại.`,
      });
    }

    // Kiểm tra ủy quyền hợp lệ của user cho phạm vi đơn vị văn bản
    const hasDelegatedApprove = (req.user.delegations || []).some(
      (del) =>
        String(del.PermissionsCsv || '').includes('DOC_APPROVE_SIGN') &&
        (!del.ScopeDepartmentId || del.ScopeDepartmentId === doc.DepartmentId || del.ScopeDepartmentId === doc.AssignedUnitId)
    );

    const check = validateTransition(doc.Direction, doc.Status, toStatus, req.user.roleCode, note, hasDelegatedApprove);
    if (!check.valid) {
      return res.status(400).json({ message: check.reason });
    }

    // Kiểm tra điều kiện nghiệp vụ bắt buộc (Section II.6 & II.8)
    if (doc.Direction === 'INCOMING' && toStatus === 'DA_HOAN_THANH') {
      const pendingTasks = await db.query(
        `SELECT COUNT(*) AS cnt FROM dbo.DocumentProcessing WHERE DocumentId = @id AND RoleInTask = 'CHU_TRI' AND Status <> 'DA_HOAN_THANH'`,
        { id }
      );
      if (Number(pendingTasks.recordset[0].cnt) > 0) {
        return res.status(400).json({
          message: 'Không thể đánh dấu hoàn thành công văn khi còn nhiệm vụ chủ trì bắt buộc chưa hoàn thành.',
        });
      }
    }

    if (doc.Direction === 'OUTGOING' && toStatus === 'DA_PHAT_HANH') {
      const sigCnt = await db.query(`SELECT COUNT(*) AS cnt FROM dbo.DocumentSignatures WHERE DocumentId = @id`, { id });
      if (Number(sigCnt.recordset[0].cnt) === 0) {
        return res.status(400).json({ message: 'Không thể phát hành văn bản đi khi chưa có chữ ký số hợp lệ.' });
      }
    }

    let finalNextStatus = toStatus;
    let allocatedNum = null;

    await db.transaction(async (tx) => {
      let extraSet = '';
      const params = {
        id,
        fromStatus: doc.Status,
        toStatus,
        by: req.user.userId,
        note: note || `Chuyển trạng thái sang ${DOC_STATUS_LABELS[toStatus] || toStatus}`,
      };

      // Phê duyệt nhiều cấp cho văn bản đi
      if (doc.Direction === 'OUTGOING' && toStatus === 'DA_PHE_DUYET') {
        const nextLevel = Number(doc.CurrentApprovalLevel || 0) + 1;
        const requiredLevels = Number(doc.ApprovalLevelRequired || 1);
        await tx.query(
          `INSERT INTO dbo.DocumentApprovals (DocumentId, StepOrder, ApproverUserId, Decision, Comment, DecidedAt)
           VALUES (@id, @step, @by, 'APPROVED', @note, SYSDATETIME())`,
          { id, step: nextLevel, by: req.user.userId, note: params.note }
        );
        if (nextLevel < requiredLevels) {
          finalNextStatus = 'CHO_PHE_DUYET';
          params.toStatus = 'CHO_PHE_DUYET';
          extraSet += `, CurrentApprovalLevel = ${nextLevel}`;
          params.note = `Phê duyệt cấp ${nextLevel}/${requiredLevels}: ${params.note}`;
        } else {
          extraSet += `, CurrentApprovalLevel = ${nextLevel}, ApprovedBy = @by`;
        }
      } else if (toStatus === 'DA_HOAN_THANH') {
        extraSet += ', ApprovedBy = @by';
        await tx.query(
          `INSERT INTO dbo.DocumentApprovals (DocumentId, StepOrder, ApproverUserId, Decision, Comment, DecidedAt)
           VALUES (@id, 1, @by, 'APPROVED', @note, SYSDATETIME())`,
          { id, by: req.user.userId, note: params.note }
        );
      }

      if (toStatus === 'YEU_CAU_CHINH_SUA' || toStatus === 'YEU_CAU_XU_LY_LAI') {
        extraSet += ', CurrentApprovalLevel = 0';
        await tx.query(
          `INSERT INTO dbo.DocumentApprovals (DocumentId, StepOrder, ApproverUserId, Decision, Comment, DecidedAt)
           VALUES (@id, 1, @by, 'REVISION_REQUESTED', @note, SYSDATETIME())`,
          { id, by: req.user.userId, note: params.note }
        );
      }

      if (toStatus === 'DA_KY') {
        const verRes = await tx.query(`SELECT ISNULL(MAX(VersionNumber), 1) AS curVer FROM dbo.DocumentVersions WHERE DocumentId = @id`, { id });
        const curVer = Number(verRes.recordset[0].curVer || 1);
        const attRes = await tx.query(`SELECT AttachmentId, Sha256Hash FROM dbo.DocumentAttachments WHERE DocumentId = @id AND IsDeleted = 0`, { id });

        const sigData = signDocumentCryptographically({
          doc,
          versionNumber: curVer,
          attachments: attRes.recordset,
          signerUser: req.user,
          externalSignature,
          externalPublicKeyPem,
        });

        extraSet += ', SignedBy = @by, VersionLock = 1';
        await tx.query(
          `INSERT INTO dbo.DocumentSignatures (DocumentId, SignerUserId, CertificateSerial, SignatureHash, Algorithm, PublicKeyPem, SignedDigest, VersionNumber)
           VALUES (@id, @by, @cert, @sigHash, @alg, @pub, @dig, @ver)`,
          {
            id,
            by: req.user.userId,
            cert: sigData.certificateSerial,
            sigHash: sigData.signatureHash,
            alg: sigData.algorithm,
            pub: sigData.publicKeyPem,
            dig: sigData.signedDigest,
            ver: curVer,
          }
        );
        await tx.query(`UPDATE dbo.DocumentAttachments SET IsOfficialSigned = 1 WHERE DocumentId = @id AND IsDeleted = 0`, { id });
      }

      if (toStatus === 'DA_PHAT_HANH') {
        allocatedNum = officialDocumentNumber || (doc.DocumentNumber && !doc.DocumentNumber.startsWith('DỰ THẢO') ? doc.DocumentNumber : await allocateAtomicNumber(tx, 'OUTGOING'));
        extraSet += ', PublishedBy = @by, PublishedAt = SYSDATETIME(), VersionLock = 1, DocumentNumber = @officialNum';
        params.officialNum = allocatedNum;

        await tx.query(
          `INSERT INTO dbo.DocumentDispatches (DocumentId, DispatchedBy, TrackingCode, Notes)
           VALUES (@id, @by, @track, @note)`,
          { id, by: req.user.userId, track: `PH-${new Date().getFullYear()}-${id}`, note: params.note }
        );
        await tx.query(
          `UPDATE dbo.DocumentRecipients SET DeliveryStatus = 'DA_GUI' WHERE DocumentId = @id AND DeliveryStatus = 'CHO_PHAT_HANH'`,
          { id }
        );
      }

      if (toStatus === 'THU_HOI') {
        extraSet += ', RecallReason = @recallReason, RecalledAt = SYSDATETIME()';
        params.recallReason = note;
      }

      if (toStatus === 'LUU_TRU') {
        extraSet += ', ArchivedAt = SYSDATETIME(), VersionLock = 1';
        if (archiveBoxCode) {
          extraSet += ', ArchiveBoxCode = @box';
          params.box = archiveBoxCode;
        }
        if (retentionYears) {
          extraSet += ', RetentionYears = @ret';
          params.ret = Number(retentionYears);
        }
      }

      const upd = await tx.query(
        `UPDATE dbo.Documents SET Status = @toStatus ${extraSet}, UpdatedAt = SYSDATETIME()
         WHERE DocumentId = @id AND Status = @fromStatus`,
        params
      );
      if (upd.rowsAffected === 0) {
        throw Object.assign(new Error('Xung đột cập nhật trạng thái đồng thời. Vui lòng thử lại.'), { statusCode: 409 });
      }

      await tx.query(
        `INSERT INTO dbo.DocumentStatusHistory (DocumentId, FromStatus, ToStatus, ChangedBy, Note)
         VALUES (@id, @fromStatus, @toStatus, @by, @note)`,
        { id, fromStatus: doc.Status, toStatus: finalNextStatus, by: req.user.userId, note: params.note }
      );
    });

    await notifyUsers([doc.CreatedBy], {
      type: 'DOC_STATUS_CHANGED',
      title: `Công văn #${id}: ${DOC_STATUS_LABELS[finalNextStatus] || finalNextStatus}`,
      message: `${doc.Title} — ${note || `Thực hiện bởi ${req.user.fullName}`}`,
      relatedEntityType: 'DOCUMENT',
      relatedEntityId: id,
    });

    await logAudit({
      req,
      action: finalNextStatus === 'DA_KY' ? 'DIGITAL_SIGN_DOC' : finalNextStatus === 'DA_PHAT_HANH' ? 'PUBLISH_DOC' : 'TRANSITION_DOC',
      entityType: 'DOCUMENT',
      entityId: `#${id}`,
      details: `Chuyển trạng thái công văn #${id}: "${doc.Status}" -> "${finalNextStatus}"${allocatedNum ? ` (Số hiệu: ${allocatedNum})` : ''}`,
      beforeData: { Status: doc.Status },
      afterData: { Status: finalNextStatus, Note: note, DocumentNumber: allocatedNum },
    });

    res.json({
      message: `Đã chuyển trạng thái sang "${DOC_STATUS_LABELS[finalNextStatus] || finalNextStatus}".`,
      status: finalNextStatus,
      documentNumber: allocatedNum,
    });
  } catch (err) {
    if (String(err.message).includes('UX_Documents_OfficialOutgoingNumber')) {
      return res.status(409).json({ message: 'Số hiệu công văn đi đã tồn tại.' });
    }
    next(err);
  }
});

// POST /api/documents/:id/resend-dispatch (Văn thư gửi lại khi phát hành/tiếp nhận gặp sự cố)
router.post('/:id/resend-dispatch', async (req, res, next) => {
  try {
    if (req.user.roleCode !== 'VAN_THU') {
      return res.status(403).json({ message: 'Chỉ Văn thư thực hiện nghiệp vụ phát hành / gửi lại văn bản.' });
    }
    const id = Number(req.params.id);
    const docRes = await db.query(`SELECT * FROM dbo.Documents WHERE DocumentId = @id AND Status = 'DA_PHAT_HANH'`, { id });
    if (!docRes.recordset[0]) {
      return res.status(400).json({ message: 'Chỉ gửi lại được văn bản ở trạng thái Đã phát hành.' });
    }
    await db.query(
      `INSERT INTO dbo.DocumentDispatches (DocumentId, DispatchedBy, TrackingCode, Notes)
       VALUES (@id, @by, @track, @note)`,
      { id, by: req.user.userId, track: `RESEND-${Date.now()}`, note: req.body?.note || 'Gửi lại văn bản điện tử cho các đơn vị chưa xác nhận' }
    );
    await logAudit({
      req,
      action: 'RESEND_DISPATCH',
      entityType: 'DOCUMENT',
      entityId: `#${id}`,
      details: `Gửi lại công văn phát hành #${id}`,
    });
    res.json({ message: 'Đã thực hiện gửi lại công văn điện tử.' });
  } catch (err) {
    next(err);
  }
});

// POST /api/documents/:id/confirm-receipt
router.post('/:id/confirm-receipt', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    await db.query(
      `UPDATE dbo.DocumentRecipients
       SET DeliveryStatus = 'DA_TIEP_NHAN', ConfirmedBy = @by, ConfirmedAt = SYSDATETIME()
       WHERE DocumentId = @id AND (DepartmentId = @deptId OR @role = 'VAN_THU')`,
      { id, by: req.user.userId, deptId: req.user.departmentId || 0, role: req.user.roleCode }
    );
    await logAudit({
      req,
      action: 'CONFIRM_DOC_RECEIPT',
      entityType: 'DOCUMENT',
      entityId: `#${id}`,
      details: `Xác nhận đã tiếp nhận văn bản phát hành #${id}`,
    });
    res.json({ message: 'Đã xác nhận tiếp nhận văn bản.' });
  } catch (err) {
    next(err);
  }
});

// POST /api/documents/:id/attachments
router.post('/:id/attachments', upload.array('files', 5), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const docRes = await db.query(`SELECT * FROM dbo.Documents WHERE DocumentId = @id AND IsDeleted = 0`, { id });
    const doc = docRes.recordset[0];
    if (!doc) return res.status(404).json({ message: 'Không tìm thấy công văn.' });

    if (!(await canAccessDocument(req.user, doc))) {
      return res.status(403).json({ message: 'Bạn không có quyền tải tệp lên công văn này.' });
    }
    if (doc.VersionLock) {
      return res.status(400).json({ message: 'Văn bản đã khóa phiên bản ký số, không thể thêm hoặc thay đổi tệp đính kèm.' });
    }

    const files = req.files || [];
    if (files.length === 0) return res.status(400).json({ message: 'Vui lòng chọn ít nhất một tệp đính kèm.' });

    const saved = [];
    for (const f of files) {
      const ext = path.extname(f.originalname).toLowerCase();
      const buf = fs.readFileSync(f.path);
      const scan = scanFileBuffer(buf, ext);
      if (!scan.safe) {
        fs.unlinkSync(f.path);
        return res.status(400).json({ message: `${f.originalname}: ${scan.reason}` });
      }
      const hash = sha256File(f.path);
      const ins = await db.query(
        `INSERT INTO dbo.DocumentAttachments (DocumentId, OriginalName, StoredName, MimeType, SizeBytes, Sha256Hash, VirusScanStatus, UploadedBy)
         OUTPUT INSERTED.*
         VALUES (@docId, @orig, @stored, @mime, @size, @hash, 'CLEAN', @by)`,
        {
          docId: id,
          orig: Buffer.from(f.originalname, 'latin1').toString('utf8'),
          stored: f.filename,
          mime: f.mimetype,
          size: f.size,
          hash,
          by: req.user.userId,
        }
      );
      saved.push(ins.recordset[0]);
    }

    await logAudit({
      req,
      action: 'UPLOAD_ATTACHMENT',
      entityType: 'DOCUMENT',
      entityId: `#${id}`,
      details: `Tải lên ${saved.length} tệp đính kèm (đã quét chữ ký tệp & tính SHA-256)`,
    });

    res.status(201).json({ message: 'Tải lên tệp an toàn thành công.', attachments: saved });
  } catch (err) {
    next(err);
  }
});

// GET /api/documents/:id/attachments/:attId/download
router.get('/:id/attachments/:attId/download', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const attId = Number(req.params.attId);
    const docRes = await db.query(`SELECT * FROM dbo.Documents WHERE DocumentId = @id`, { id });
    const doc = docRes.recordset[0];
    if (!doc) return res.status(404).json({ message: 'Không tìm thấy công văn.' });

    if (!(await canAccessDocument(req.user, doc))) {
      return res.status(403).json({ message: 'Bạn không có quyền tải xuống tệp đính kèm này.' });
    }

    const attRes = await db.query(
      `SELECT * FROM dbo.DocumentAttachments WHERE AttachmentId = @attId AND DocumentId = @id AND IsDeleted = 0`,
      { attId, id }
    );
    const att = attRes.recordset[0];
    if (!att) return res.status(404).json({ message: 'Không tìm thấy tệp đính kèm.' });

    // Phòng chống Path Traversal
    const safeStoredName = path.basename(att.StoredName);
    const filePath = path.join(getStorageDir(), safeStoredName);
    if (!fs.existsSync(filePath)) return res.status(404).json({ message: 'Tệp vật lý không tồn tại trên kho lưu trữ.' });

    const currentHash = sha256File(filePath);
    if (currentHash !== att.Sha256Hash) {
      return res.status(500).json({ message: 'Cảnh báo toàn vẹn dữ liệu: Mã SHA-256 tệp không khớp!' });
    }

    await logAudit({
      req,
      action: 'DOWNLOAD_ATTACHMENT',
      entityType: 'ATTACHMENT',
      entityId: `#${attId}`,
      details: `Tải xuống tài liệu "${att.OriginalName}" (Công văn #${id})`,
    });

    res.setHeader('Content-Type', att.MimeType);
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(att.OriginalName)}`);
    fs.createReadStream(filePath).pipe(res);
  } catch (err) {
    next(err);
  }
});

// DELETE /api/documents/:id/attachments/:attId
router.delete('/:id/attachments/:attId', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const attId = Number(req.params.attId);
    const attRes = await db.query(
      `SELECT * FROM dbo.DocumentAttachments WHERE AttachmentId = @attId AND DocumentId = @id AND IsDeleted = 0`,
      { attId, id }
    );
    const att = attRes.recordset[0];
    if (!att) return res.status(404).json({ message: 'Không tìm thấy tệp đính kèm.' });

    if (att.IsOfficialSigned) {
      return res.status(403).json({ message: 'Nghiêm cấm xóa tệp văn bản chính thức đã ký số.' });
    }
    if (att.UploadedBy !== req.user.userId && req.user.roleCode !== 'VAN_THU') {
      return res.status(403).json({ message: 'Bạn không có quyền xóa tệp này.' });
    }

    await db.query(`UPDATE dbo.DocumentAttachments SET IsDeleted = 1 WHERE AttachmentId = @attId`, { attId });
    await logAudit({
      req,
      action: 'DELETE_ATTACHMENT',
      entityType: 'ATTACHMENT',
      entityId: `#${attId}`,
      details: `Gỡ tệp đính kèm "${att.OriginalName}" khỏi công văn #${id}`,
      severity: 'WARNING',
    });

    res.json({ message: 'Đã xóa tệp đính kèm.' });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/documents/:id (Soft delete)
router.delete('/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!['ADMIN', 'VAN_THU'].includes(req.user.roleCode)) {
      return res.status(403).json({ message: 'Chỉ Văn thư hoặc Quản trị viên mới được phép đưa vào thùng rác lưu giữ.' });
    }
    const docRes = await db.query(`SELECT * FROM dbo.Documents WHERE DocumentId = @id AND IsDeleted = 0`, { id });
    const doc = docRes.recordset[0];
    if (!doc) return res.status(404).json({ message: 'Không tìm thấy công văn.' });
    if (doc.Status === 'LUU_TRU' || doc.VersionLock) {
      return res.status(400).json({ message: 'Không thể xóa tài liệu đang trong nghĩa vụ lưu giữ hoặc đã ký số phát hành.' });
    }

    await db.query(
      `UPDATE dbo.Documents SET IsDeleted = 1, DeletedAt = SYSDATETIME(), DeletedBy = @by WHERE DocumentId = @id`,
      { id, by: req.user.userId }
    );

    await logAudit({
      req,
      action: 'SOFT_DELETE_DOCUMENT',
      entityType: 'DOCUMENT',
      entityId: `#${id}`,
      details: `Đưa công văn #${id} vào thùng rác chờ khôi phục`,
      severity: 'WARNING',
    });

    res.json({ message: 'Đã chuyển công văn vào thùng rác (có thể khôi phục).' });
  } catch (err) {
    next(err);
  }
});

// POST /api/documents/:id/restore
router.post('/:id/restore', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!['ADMIN', 'VAN_THU'].includes(req.user.roleCode)) {
      return res.status(403).json({ message: 'Bạn không có quyền khôi phục công văn.' });
    }
    await db.query(`UPDATE dbo.Documents SET IsDeleted = 0, DeletedAt = NULL, DeletedBy = NULL WHERE DocumentId = @id`, { id });
    await logAudit({
      req,
      action: 'RESTORE_DOCUMENT',
      entityType: 'DOCUMENT',
      entityId: `#${id}`,
      details: `Khôi phục công văn #${id} từ thùng rác`,
    });
    res.json({ message: 'Đã khôi phục công văn thành công.' });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
