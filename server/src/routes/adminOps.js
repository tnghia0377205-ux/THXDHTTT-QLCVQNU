const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const db = require('../config/db');
const { authenticate } = require('../middleware/auth');
const { requireRole, requirePermission } = require('../middleware/rbac');
const { logAudit } = require('../services/auditService');
const { getStorageDir } = require('../services/fileSecurityService');
const { sendTestSmtpEmail, getSmtpStatus, updateSmtpConfig } = require('../services/emailService');

const router = express.Router();
router.use(authenticate);

// --- ỦY QUYỀN CÓ THỜI HẠN (LANH_DAO / ADMIN) ---
router.get('/delegations', async (req, res, next) => {
  try {
    if (!['LANH_DAO', 'ADMIN'].includes(req.user.roleCode)) {
      return res.status(403).json({ message: 'Không có quyền xem danh sách ủy quyền.' });
    }
    const r = await db.query(
      `SELECT dl.*, fu.FullName AS FromUserName, tu.FullName AS ToUserName, d.Name AS ScopeDepartmentName
       FROM dbo.Delegations dl
       JOIN dbo.Users fu ON fu.UserId = dl.FromUserId
       JOIN dbo.Users tu ON tu.UserId = dl.ToUserId
       LEFT JOIN dbo.Departments d ON d.DepartmentId = dl.ScopeDepartmentId
       WHERE (@role = 'ADMIN' OR dl.FromUserId = @uid OR dl.ToUserId = @uid)
       ORDER BY dl.CreatedAt DESC`,
      { role: req.user.roleCode, uid: req.user.userId }
    );
    res.json({ delegations: r.recordset });
  } catch (err) {
    next(err);
  }
});

router.post('/delegations', async (req, res, next) => {
  try {
    if (req.user.roleCode !== 'LANH_DAO') {
      return res.status(403).json({ message: 'Chỉ Lãnh đạo được tạo ủy quyền thẩm quyền xử lý/phê duyệt có thời hạn.' });
    }
    const { toUserId, scopeDepartmentId, permissionsCsv, startDate, endDate, reason } = req.body || {};
    if (!toUserId || !startDate || !endDate || String(reason || '').trim().length < 5) {
      return res.status(400).json({ message: 'Vui lòng nhập đầy đủ người nhận ủy quyền, thời hạn và lý do.' });
    }
    if (Number(toUserId) === req.user.userId) {
      return res.status(400).json({ message: 'Không thể tự ủy quyền cho chính mình.' });
    }

    const ins = await db.query(
      `INSERT INTO dbo.Delegations (FromUserId, ToUserId, ScopeDepartmentId, PermissionsCsv, StartDate, EndDate, Reason)
       OUTPUT INSERTED.*
       VALUES (@from, @to, @dept, @perms, @start, @end, @reason)`,
      {
        from: req.user.userId,
        to: Number(toUserId),
        dept: scopeDepartmentId ? Number(scopeDepartmentId) : null,
        perms: permissionsCsv || 'DOC_ASSIGN,DOC_APPROVE_SIGN',
        start: startDate,
        end: endDate,
        reason,
      }
    );

    await logAudit({
      req,
      action: 'CREATE_DELEGATION',
      entityType: 'DELEGATION',
      entityId: `#${ins.recordset[0].DelegationId}`,
      details: `Ủy quyền cho User #${toUserId} từ ${startDate} đến ${endDate}: ${reason}`,
      severity: 'WARNING',
    });
    res.status(201).json({ message: 'Đã thiết lập ủy quyền có thời hạn.', delegation: ins.recordset[0] });
  } catch (err) {
    next(err);
  }
});

router.delete('/delegations/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    await db.query(
      `UPDATE dbo.Delegations SET IsActive = 0 WHERE DelegationId = @id AND (FromUserId = @uid OR @role = 'ADMIN')`,
      { id, uid: req.user.userId, role: req.user.roleCode }
    );
    await logAudit({
      req,
      action: 'REVOKE_DELEGATION',
      entityType: 'DELEGATION',
      entityId: `#${id}`,
      details: `Thu hồi ủy quyền #${id}`,
    });
    res.json({ message: 'Đã thu hồi ủy quyền.' });
  } catch (err) {
    next(err);
  }
});

// --- QUẢN TRỊ KỸ THUẬT (CHỈ ADMIN) ---
router.get('/system-health', requireRole('ADMIN'), async (_req, res, next) => {
  try {
    const start = Date.now();
    const dbPing = await db.ping();
    const dbLatencyMs = Date.now() - start;

    const countsRes = await db.query(`
      SELECT
        (SELECT COUNT(*) FROM dbo.Users WHERE IsActive = 1) AS ActiveUsers,
        (SELECT COUNT(*) FROM dbo.UserSessions WHERE IsRevoked = 0 AND ExpiresAt > SYSDATETIME()) AS ActiveSessions,
        (SELECT COUNT(*) FROM dbo.Documents WHERE IsDeleted = 0) AS ActiveDocuments,
        (SELECT COUNT(*) FROM dbo.DocumentAttachments WHERE IsDeleted = 0) AS ActiveAttachments,
        (SELECT ISNULL(SUM(SizeBytes), 0) FROM dbo.DocumentAttachments WHERE IsDeleted = 0) AS DbAttachmentBytes,
        (SELECT COUNT(*) FROM dbo.AuditLogs) AS TotalAuditLogs,
        (SELECT COUNT(*) FROM dbo.SecurityEvents WHERE Resolved = 0) AS UnresolvedSecurityEvents
    `);

    const storageDir = getStorageDir();
    const files = fs.existsSync(storageDir) ? fs.readdirSync(storageDir) : [];
    let diskBytes = 0;
    for (const f of files) {
      try {
        diskBytes += fs.statSync(path.join(storageDir, f)).size;
      } catch {}
    }

    res.json({
      status: 'HEALTHY',
      dbName: dbPing.dbName,
      dbLatencyMs,
      uptimeSeconds: Math.round(process.uptime()),
      memoryMb: Math.round(process.memoryUsage().rss / 1024 / 1024),
      storageFileCount: files.length,
      storageDiskBytes: diskBytes,
      metrics: countsRes.recordset[0],
    });
  } catch (err) {
    next(err);
  }
});

router.get('/configs', requireRole('ADMIN'), requirePermission('SYSTEM_CONFIG'), async (_req, res, next) => {
  try {
    const r = await db.query(`SELECT * FROM dbo.SystemConfigs ORDER BY ConfigGroup, ConfigKey`);
    res.json({ configs: r.recordset });
  } catch (err) {
    next(err);
  }
});

router.put('/configs/:key', requireRole('ADMIN'), requirePermission('SYSTEM_CONFIG'), async (req, res, next) => {
  try {
    const key = req.params.key;
    const value = String(req.body?.configValue ?? '').trim();
    if (!value && !key.startsWith('SMTP.')) {
      return res.status(400).json({ message: 'Giá trị cấu hình không được rỗng.' });
    }

    await db.query(
      `UPDATE dbo.SystemConfigs SET ConfigValue = @val, UpdatedBy = @by, UpdatedAt = SYSDATETIME() WHERE ConfigKey = @key`,
      { key, val: value, by: req.user.userId }
    );
    await logAudit({
      req,
      action: 'UPDATE_SYSTEM_CONFIG',
      entityType: 'CONFIG',
      entityId: key,
      details: `Cập nhật cấu hình ${key} = ${value}`,
      severity: 'WARNING',
    });
    res.json({ message: 'Đã lưu cấu hình hệ thống.' });
  } catch (err) {
    next(err);
  }
});

// GET /api/admin/smtp-config & PUT /api/admin/smtp-config
router.get('/smtp-config', requireRole('ADMIN'), requirePermission('SYSTEM_CONFIG'), async (_req, res, next) => {
  try {
    const status = await getSmtpStatus();
    res.json({ smtp: status });
  } catch (err) {
    next(err);
  }
});

router.put('/smtp-config', requireRole('ADMIN'), requirePermission('SYSTEM_CONFIG'), async (req, res, next) => {
  try {
    const host = String(req.body?.host || '').trim();
    const user = String(req.body?.user || '').trim();
    const port = Number(req.body?.port || 587);
    const secure = req.body?.secure !== undefined ? Boolean(req.body.secure) : port === 465;
    const from = String(req.body?.from || '').trim();
    const pass = typeof req.body?.pass === 'string' ? req.body.pass : '';

    if (!host || !user) {
      return res.status(400).json({ message: 'Vui lòng nhập đầy đủ Máy chủ SMTP (SMTP_HOST) và Tài khoản gửi (SMTP_USER).' });
    }
    if (!Number.isFinite(port) || port < 1 || port > 65535) {
      return res.status(400).json({ message: 'Cổng SMTP không hợp lệ (1 - 65535).' });
    }

    const result = await updateSmtpConfig({
      host,
      port,
      secure,
      user,
      pass,
      from,
      updatedByUserId: req.user.userId,
    });

    await logAudit({
      req,
      action: 'UPDATE_SMTP_CONFIG',
      entityType: 'SYSTEM_CONFIG',
      entityId: 'SMTP',
      details: `Cập nhật cấu hình SMTP (${host}:${port}, user=${user}, verified=${result.verified}, pass=${pass ? '[REDACTED]' : 'UNCHANGED'})`,
      severity: 'INFO',
    });

    res.json(result);
  } catch (err) {
    next(err);
  }
});

// GET /api/admin/email-logs & POST /api/admin/test-email
router.get('/email-logs', requireRole('ADMIN'), async (_req, res, next) => {
  try {
    const r = await db.query(
      `SELECT TOP 50 e.*, u.Username, u.FullName
       FROM dbo.EmailLogs e
       LEFT JOIN dbo.Users u ON u.UserId = e.UserId
       ORDER BY e.CreatedAt DESC`
    );
    res.json({ emailLogs: r.recordset });
  } catch (err) {
    next(err);
  }
});

router.post('/test-email', requireRole('ADMIN'), async (req, res, next) => {
  try {
    const toEmail = String(req.body?.toEmail || req.user.email || '').trim();
    if (!toEmail) return res.status(400).json({ message: 'Vui lòng nhập địa chỉ email nhận kiểm thử.' });
    const result = await sendTestSmtpEmail({ toEmail, sentByUserId: req.user.userId });
    res.status(result.sent ? 200 : 400).json(result);
  } catch (err) {
    next(err);
  }
});

router.get('/backups', requireRole('ADMIN'), requirePermission('BACKUP_MANAGE'), async (_req, res, next) => {
  try {
    const r = await db.query(
      `SELECT b.*, u.FullName AS CreatedByName
       FROM dbo.BackupRecords b
       LEFT JOIN dbo.Users u ON u.UserId = b.CreatedBy
       ORDER BY b.CreatedAt DESC`
    );
    res.json({ backups: r.recordset });
  } catch (err) {
    next(err);
  }
});

router.post('/backups', requireRole('ADMIN'), requirePermission('BACKUP_MANAGE'), async (req, res, next) => {
  try {
    const backupDir = path.join(__dirname, '..', '..', '..', 'backups');
    fs.mkdirSync(backupDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');

    let bakPath;
    let backupType = 'FULL_DB';
    if (db.DB_CLIENT === 'postgres') {
      backupType = 'LOGICAL_JSON';
      bakPath = path.join(backupDir, `CongVanSoQNU_PG_${stamp}.json`);
      const [depts, users, docs, tasks, sigs, cfgs] = await Promise.all([
        db.query(`SELECT * FROM dbo.Departments`),
        db.query(`SELECT UserId, StaffCode, Username, FullName, Email, Phone, RoleCode, DepartmentId, IsActive FROM dbo.Users`),
        db.query(`SELECT * FROM dbo.Documents`),
        db.query(`SELECT * FROM dbo.DocumentProcessing`),
        db.query(`SELECT * FROM dbo.DocumentSignatures`),
        db.query(`SELECT * FROM dbo.SystemConfigs`),
      ]);
      fs.writeFileSync(
        bakPath,
        JSON.stringify(
          {
            exportedAt: new Date().toISOString(),
            engine: 'postgresql',
            tables: {
              Departments: depts.recordset,
              Users: users.recordset,
              Documents: docs.recordset,
              DocumentProcessing: tasks.recordset,
              DocumentSignatures: sigs.recordset,
              SystemConfigs: cfgs.recordset,
            },
          },
          null,
          2
        ),
        'utf8'
      );
    } else {
      bakPath = path.join(backupDir, `CongVanSoQNU_${stamp}.bak`);
      // Thực hiện BACKUP DATABASE thật trên SQL Server 2022
      await db.query(`BACKUP DATABASE [CongVanSoQNU] TO DISK = @bakPath WITH INIT, NAME = N'CongVanSoQNU-FullBackup'`, {
        bakPath,
      });
    }

    const stat = fs.existsSync(bakPath) ? fs.statSync(bakPath) : { size: 0 };
    const sha256 = fs.existsSync(bakPath)
      ? crypto.createHash('sha256').update(fs.readFileSync(bakPath)).digest('hex')
      : null;

    const ins = await db.query(
      `INSERT INTO dbo.BackupRecords (BackupType, FilePath, SizeBytes, Sha256Hash, Status, CreatedBy)
       OUTPUT INSERTED.*
       VALUES (@bType, @fp, @sz, @hash, 'COMPLETED', @by)`,
      { bType: backupType, fp: bakPath, sz: stat.size, hash: sha256, by: req.user.userId }
    );

    await logAudit({
      req,
      action: 'CREATE_DB_BACKUP',
      entityType: 'BACKUP',
      entityId: `#${ins.recordset[0].BackupId}`,
      details: `Sao lưu CSDL CongVanSoQNU thành công (${(stat.size / 1024 / 1024).toFixed(2)} MB)`,
      severity: 'INFO',
    });

    res.status(201).json({ message: 'Đã sao lưu cơ sở dữ liệu thành công.', backup: ins.recordset[0] });
  } catch (err) {
    next(err);
  }
});

router.post('/backups/:id/verify', requireRole('ADMIN'), requirePermission('BACKUP_MANAGE'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const bRes = await db.query(`SELECT * FROM dbo.BackupRecords WHERE BackupId = @id`, { id });
    const bak = bRes.recordset[0];
    if (!bak || !fs.existsSync(bak.FilePath)) {
      return res.status(404).json({ message: 'Không tìm thấy tệp sao lưu trên đĩa.' });
    }

    if (db.DB_CLIENT === 'postgres' || bak.BackupType === 'LOGICAL_JSON') {
      const actualHash = crypto.createHash('sha256').update(fs.readFileSync(bak.FilePath)).digest('hex');
      if (bak.Sha256Hash && actualHash !== bak.Sha256Hash) {
        return res.status(400).json({ message: 'Checksum SHA-256 của tệp sao lưu không khớp!' });
      }
      JSON.parse(fs.readFileSync(bak.FilePath, 'utf8'));
    } else {
      await db.query(`RESTORE VERIFYONLY FROM DISK = @fp`, { fp: bak.FilePath });
    }
    await db.query(`UPDATE dbo.BackupRecords SET VerifiedAt = SYSDATETIME(), Status = 'VERIFIED' WHERE BackupId = @id`, { id });

    await logAudit({
      req,
      action: 'VERIFY_DB_BACKUP',
      entityType: 'BACKUP',
      entityId: `#${id}`,
      details: `Kiểm thử khả năng phục hồi bản sao lưu #${id} thành công`,
    });

    res.json({ message: 'Kiểm thử toàn vẹn bản sao lưu thành công!' });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
