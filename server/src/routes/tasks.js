const express = require('express');
const { z } = require('zod');
const db = require('../config/db');
const { authenticate } = require('../middleware/auth');
const { canAccessDocument } = require('../middleware/rbac');
const { validateBody } = require('../middleware/validate');
const { logAudit } = require('../services/auditService');
const { notifyUsers } = require('../services/notificationService');

const router = express.Router();
router.use(authenticate);

// GET /api/tasks
router.get('/', async (req, res, next) => {
  try {
    const status = req.query.status || null;
    const onlyMine = req.query.onlyMine === 'true' || req.user.roleCode === 'CHUYEN_VIEN';
    const overdueOnly = req.query.overdue === 'true';
    const search = req.query.search ? `%${String(req.query.search).trim()}%` : null;

    const r = await db.query(
      `SELECT t.*,
              d.Title AS DocumentTitle, d.DocumentNumber, d.IncomingNumber, d.Direction,
              d.Urgency, d.Confidentiality, d.Status AS DocumentStatus,
              au.FullName AS AssignedToName, au.Position AS AssignedToPosition,
              ab.FullName AS AssignedByName,
              dept.Name AS AssignedToDeptName
       FROM dbo.DocumentProcessing t
       JOIN dbo.Documents d ON d.DocumentId = t.DocumentId AND d.IsDeleted = 0
       JOIN dbo.Users au ON au.UserId = t.AssignedToUserId
       JOIN dbo.Users ab ON ab.UserId = t.AssignedByUserId
       LEFT JOIN dbo.Departments dept ON dept.DepartmentId = au.DepartmentId
       WHERE (@onlyMine = 0 OR t.AssignedToUserId = @userId)
         AND (@role <> 'ADMIN' OR d.Confidentiality = 'THUONG' OR t.AssignedToUserId = @userId)
         AND (@status IS NULL OR t.Status = @status)
         AND (@overdue = 0 OR (COALESCE(t.ExtendedDueDate, t.DueDate) IS NOT NULL AND COALESCE(t.ExtendedDueDate, t.DueDate) < CAST(GETDATE() AS DATE) AND t.Status NOT IN ('DA_HOAN_THANH', 'TRA_LAI', 'DA_HUY')))
         AND (@search IS NULL OR d.Title LIKE @search OR d.DocumentNumber LIKE @search OR d.IncomingNumber LIKE @search OR t.Instruction LIKE @search OR au.FullName LIKE @search)
       ORDER BY
         CASE WHEN t.Status = 'DA_HOAN_THANH' THEN 1 ELSE 0 END,
         COALESCE(t.ExtendedDueDate, t.DueDate) ASC,
         t.CreatedAt DESC`,
      {
        onlyMine: onlyMine ? 1 : 0,
        userId: req.user.userId,
        role: req.user.roleCode,
        status,
        overdue: overdueOnly ? 1 : 0,
        search,
      }
    );

    res.json({ tasks: r.recordset });
  } catch (err) {
    next(err);
  }
});

// GET /api/tasks/:id/history (Lịch sử phân công lại & gia hạn)
router.get('/:id/history', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const r = await db.query(
      `SELECT h.*, oa.FullName AS OldAssigneeName, na.FullName AS NewAssigneeName, cb.FullName AS ChangedByName
       FROM dbo.DocumentProcessingHistory h
       LEFT JOIN dbo.Users oa ON oa.UserId = h.OldAssigneeId
       LEFT JOIN dbo.Users na ON na.UserId = h.NewAssigneeId
       JOIN dbo.Users cb ON cb.UserId = h.ChangedBy
       WHERE h.TaskId = @id ORDER BY h.ChangedAt DESC`,
      { id }
    );
    res.json({ history: r.recordset });
  } catch (err) {
    next(err);
  }
});

const assignSchema = z.object({
  documentId: z.coerce.number().int().positive(),
  assignees: z
    .array(
      z.object({
        userId: z.coerce.number().int().positive(),
        roleInTask: z.enum(['CHU_TRI', 'PHOI_HOP']).default('CHU_TRI'),
      })
    )
    .min(1, 'Vui lòng chọn ít nhất 1 người xử lý.'),
  instruction: z.string().trim().min(3, 'Vui lòng nhập nội dung chỉ đạo').max(1000),
  priority: z.enum(['THAP', 'BINH_THUONG', 'CAO', 'KHAN']).default('BINH_THUONG'),
  dueDate: z.string().optional().nullable(),
});

// POST /api/tasks/assign (Chỉ LANH_DAO hoặc người được ủy quyền DOC_ASSIGN)
router.post('/assign', validateBody(assignSchema), async (req, res, next) => {
  try {
    const canAssign = req.user.roleCode === 'LANH_DAO' || (req.user.permissions || []).includes('DOC_ASSIGN');
    if (!canAssign) {
      return res.status(403).json({ message: 'Theo ma trận phân quyền, chỉ Lãnh đạo (hoặc người được ủy quyền) mới được phân công nhiệm vụ.' });
    }
    const data = req.validatedBody;
    const docRes = await db.query(`SELECT * FROM dbo.Documents WHERE DocumentId = @id AND IsDeleted = 0`, {
      id: data.documentId,
    });
    const doc = docRes.recordset[0];
    if (!doc) return res.status(404).json({ message: 'Không tìm thấy công văn.' });
    if (!(await canAccessDocument(req.user, doc))) {
      return res.status(403).json({ message: 'Bạn không có quyền truy cập công văn này để phân công.' });
    }

    await db.transaction(async (tx) => {
      for (const a of data.assignees) {
        // Kiểm tra tài khoản người nhận đang hoạt động
        const uRes = await tx.query(`SELECT UserId, IsActive, AccountStatus FROM dbo.Users WHERE UserId = @uid`, {
          uid: a.userId,
        });
        const target = uRes.recordset[0];
        if (!target || !target.IsActive || target.AccountStatus === 'DISABLED') {
          throw Object.assign(new Error(`Tài khoản cán bộ #${a.userId} không còn hoạt động.`), { statusCode: 400 });
        }

        // Ngăn tạo nhiệm vụ trùng lặp đang mở cho cùng cán bộ trên cùng công văn
        const dupRes = await tx.query(
          `SELECT TOP 1 TaskId FROM dbo.DocumentProcessing
           WHERE DocumentId = @docId AND AssignedToUserId = @toUser AND Status NOT IN ('DA_HOAN_THANH', 'TRA_LAI', 'DA_HUY')`,
          { docId: data.documentId, toUser: a.userId }
        );
        if (dupRes.recordset.length > 0) {
          throw Object.assign(new Error(`Cán bộ #${a.userId} đang có nhiệm vụ chưa hoàn thành trên công văn này.`), {
            statusCode: 409,
          });
        }

        const ins = await tx.query(
          `INSERT INTO dbo.DocumentProcessing (
             DocumentId, AssignedToUserId, AssignedByUserId, RoleInTask,
             Instruction, Priority, DueDate, Status, ProgressPercent
           )
           OUTPUT INSERTED.TaskId
           VALUES (@docId, @toUser, @byUser, @roleInTask, @instruction, @priority, @dueDate, 'CHUA_TIEP_NHAN', 0)`,
          {
            docId: data.documentId,
            toUser: a.userId,
            byUser: req.user.userId,
            roleInTask: a.roleInTask,
            instruction: data.instruction,
            priority: data.priority,
            dueDate: data.dueDate || doc.DueDate || null,
          }
        );

        await tx.query(
          `INSERT INTO dbo.DocumentProcessingHistory (TaskId, ActionType, NewAssigneeId, NewDueDate, Reason, ChangedBy)
           VALUES (@tid, 'ASSIGN', @toUser, @due, @reason, @by)`,
          {
            tid: ins.recordset[0].TaskId,
            toUser: a.userId,
            due: data.dueDate || doc.DueDate || null,
            reason: data.instruction,
            by: req.user.userId,
          }
        );
      }

      if (doc.Direction === 'INCOMING' && ['DA_TIEP_NHAN', 'CHO_PHAN_CONG'].includes(doc.Status)) {
        await tx.query(`UPDATE dbo.Documents SET Status = 'DANG_XU_LY', UpdatedAt = SYSDATETIME() WHERE DocumentId = @id`, {
          id: doc.DocumentId,
        });
        await tx.query(
          `INSERT INTO dbo.DocumentStatusHistory (DocumentId, FromStatus, ToStatus, ChangedBy, Note)
           VALUES (@id, @from, 'DANG_XU_LY', @by, N'Phân công chuyên viên xử lý')`,
          { id: doc.DocumentId, from: doc.Status, by: req.user.userId }
        );
      }
    });

    await notifyUsers(
      data.assignees.map((a) => a.userId),
      {
        type: 'TASK_ASSIGNED',
        title: `Nhiệm vụ mới: ${doc.DocumentNumber || doc.IncomingNumber || '#' + doc.DocumentId}`,
        message: `${req.user.fullName} đã giao nhiệm vụ: ${data.instruction}`,
        relatedEntityType: 'DOCUMENT',
        relatedEntityId: doc.DocumentId,
      }
    );

    await logAudit({
      req,
      action: 'ASSIGN_TASK',
      entityType: 'DOCUMENT',
      entityId: `#${doc.DocumentId}`,
      details: `Phân công ${data.assignees.length} cán bộ xử lý công văn #${doc.DocumentId}`,
      afterData: data,
    });

    res.status(201).json({ message: 'Phân công nhiệm vụ thành công.' });
  } catch (err) {
    next(err);
  }
});

// POST /api/tasks/:id/reassign (Lãnh đạo phân công lại / chuyển tiếp nhiệm vụ)
router.post('/:id/reassign', async (req, res, next) => {
  try {
    const canAssign = req.user.roleCode === 'LANH_DAO' || (req.user.permissions || []).includes('DOC_ASSIGN');
    if (!canAssign) {
      return res.status(403).json({ message: 'Chỉ Lãnh đạo được phân công lại nhiệm vụ.' });
    }
    const id = Number(req.params.id);
    const newAssigneeId = Number(req.body?.newAssigneeId);
    const reason = String(req.body?.reason || '').trim();
    if (!newAssigneeId || reason.length < 3) {
      return res.status(400).json({ message: 'Vui lòng chọn cán bộ mới và nhập lý do điều chuyển.' });
    }

    const tRes = await db.query(`SELECT * FROM dbo.DocumentProcessing WHERE TaskId = @id`, { id });
    const task = tRes.recordset[0];
    if (!task) return res.status(404).json({ message: 'Không tìm thấy nhiệm vụ.' });

    const uRes = await db.query(`SELECT UserId, IsActive, AccountStatus FROM dbo.Users WHERE UserId = @uid`, { uid: newAssigneeId });
    if (!uRes.recordset[0]?.IsActive || uRes.recordset[0]?.AccountStatus === 'DISABLED') {
      return res.status(400).json({ message: 'Cán bộ được chuyển tiếp không hoạt động.' });
    }

    await db.transaction(async (tx) => {
      await tx.query(
        `UPDATE dbo.DocumentProcessing
         SET AssignedToUserId = @newUid, Status = 'CHUA_TIEP_NHAN', AcknowledgedAt = NULL, ReturnReason = NULL, UpdatedAt = SYSDATETIME()
         WHERE TaskId = @id`,
        { id, newUid: newAssigneeId }
      );
      await tx.query(
        `INSERT INTO dbo.DocumentProcessingHistory (TaskId, ActionType, OldAssigneeId, NewAssigneeId, Reason, ChangedBy)
         VALUES (@id, 'REASSIGN', @oldUid, @newUid, @reason, @by)`,
        { id, oldUid: task.AssignedToUserId, newUid: newAssigneeId, reason, by: req.user.userId }
      );
    });

    await notifyUsers([newAssigneeId, task.AssignedToUserId], {
      type: 'TASK_REASSIGNED',
      title: `Điều chuyển nhiệm vụ #${id}`,
      message: `${req.user.fullName} điều chuyển phụ trách nhiệm vụ #${id}. Lý do: ${reason}`,
      relatedEntityType: 'DOCUMENT',
      relatedEntityId: task.DocumentId,
    });

    await logAudit({
      req,
      action: 'REASSIGN_TASK',
      entityType: 'TASK',
      entityId: `#${id}`,
      details: `Phân công lại nhiệm vụ #${id} từ User #${task.AssignedToUserId} sang User #${newAssigneeId}`,
      beforeData: { AssignedToUserId: task.AssignedToUserId },
      afterData: { AssignedToUserId: newAssigneeId, Reason: reason },
    });

    res.json({ message: 'Đã phân công lại nhiệm vụ thành công.' });
  } catch (err) {
    next(err);
  }
});

// POST /api/tasks/:id/acknowledge
router.post('/:id/acknowledge', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const tRes = await db.query(`SELECT * FROM dbo.DocumentProcessing WHERE TaskId = @id`, { id });
    const task = tRes.recordset[0];
    if (!task) return res.status(404).json({ message: 'Không tìm thấy nhiệm vụ.' });
    if (task.AssignedToUserId !== req.user.userId) {
      return res.status(403).json({ message: 'Chỉ người được phân công mới được xác nhận tiếp nhận nhiệm vụ.' });
    }
    if (task.Status !== 'CHUA_TIEP_NHAN') {
      return res.status(400).json({ message: 'Nhiệm vụ đã được tiếp nhận hoặc đã chuyển bước khác.' });
    }

    await db.query(
      `UPDATE dbo.DocumentProcessing SET Status = 'DA_TIEP_NHAN', AcknowledgedAt = SYSDATETIME(), UpdatedAt = SYSDATETIME() WHERE TaskId = @id`,
      { id }
    );

    await logAudit({
      req,
      action: 'ACKNOWLEDGE_TASK',
      entityType: 'TASK',
      entityId: `#${id}`,
      details: `Xác nhận tiếp nhận nhiệm vụ #${id}`,
    });

    res.json({ message: 'Đã xác nhận tiếp nhận nhiệm vụ.' });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/tasks/:id/progress
router.patch('/:id/progress', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const { progressPercent, resultReport, submitForApproval } = req.body || {};
    const tRes = await db.query(`SELECT * FROM dbo.DocumentProcessing WHERE TaskId = @id`, { id });
    const task = tRes.recordset[0];
    if (!task) return res.status(404).json({ message: 'Không tìm thấy nhiệm vụ.' });
    if (task.AssignedToUserId !== req.user.userId) {
      return res.status(403).json({ message: 'Bạn không có quyền cập nhật nhiệm vụ của người khác.' });
    }
    if (['DA_HOAN_THANH', 'TRA_LAI', 'DA_HUY'].includes(task.Status)) {
      return res.status(400).json({ message: 'Không thể cập nhật tiến độ cho nhiệm vụ đã kết thúc.' });
    }

    const pct = Math.min(100, Math.max(0, Number(progressPercent ?? task.ProgressPercent)));
    const nextStatus = submitForApproval ? 'CHO_XAC_NHAN' : 'DANG_XU_LY';

    await db.transaction(async (tx) => {
      await tx.query(
        `UPDATE dbo.DocumentProcessing
         SET ProgressPercent = @pct,
             ResultReport = COALESCE(@report, ResultReport),
             Status = @status,
             CompletedAt = CASE WHEN @submit = 1 THEN SYSDATETIME() ELSE CompletedAt END,
             UpdatedAt = SYSDATETIME()
         WHERE TaskId = @id`,
        {
          id,
          pct: submitForApproval ? 100 : pct,
          report: resultReport || null,
          status: nextStatus,
          submit: submitForApproval ? 1 : 0,
        }
      );

      if (submitForApproval) {
        const docRes = await tx.query(`SELECT * FROM dbo.Documents WHERE DocumentId = @docId`, { docId: task.DocumentId });
        const doc = docRes.recordset[0];
        if (doc && doc.Direction === 'INCOMING' && ['DANG_XU_LY', 'YEU_CAU_XU_LY_LAI'].includes(doc.Status)) {
          await tx.query(`UPDATE dbo.Documents SET Status = 'CHO_XAC_NHAN', UpdatedAt = SYSDATETIME() WHERE DocumentId = @docId`, {
            docId: doc.DocumentId,
          });
          await tx.query(
            `INSERT INTO dbo.DocumentStatusHistory (DocumentId, FromStatus, ToStatus, ChangedBy, Note)
             VALUES (@docId, @from, 'CHO_XAC_NHAN', @by, N'Chuyên viên báo cáo hoàn thành xử lý')`,
            { docId: doc.DocumentId, from: doc.Status, by: req.user.userId }
          );
        }
      }
    });

    if (submitForApproval) {
      await notifyUsers([task.AssignedByUserId], {
        type: 'TASK_SUBMITTED',
        title: `Nhiệm vụ #${id} đã trình báo cáo kết quả`,
        message: `${req.user.fullName} đã gửi kết quả xử lý công văn #${task.DocumentId} chờ xác nhận.`,
        relatedEntityType: 'DOCUMENT',
        relatedEntityId: task.DocumentId,
      });
    }

    await logAudit({
      req,
      action: submitForApproval ? 'SUBMIT_TASK_RESULT' : 'UPDATE_TASK_PROGRESS',
      entityType: 'TASK',
      entityId: `#${id}`,
      details: `Cập nhật tiến độ nhiệm vụ #${id}: ${submitForApproval ? '100% (Chờ duyệt KQ)' : `${pct}%`}`,
    });

    res.json({ message: submitForApproval ? 'Đã gửi kết quả trình Lãnh đạo xác nhận.' : 'Đã cập nhật tiến độ nhiệm vụ.' });
  } catch (err) {
    next(err);
  }
});

// POST /api/tasks/:id/return
router.post('/:id/return', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const reason = String(req.body?.reason || '').trim();
    if (reason.length < 5) return res.status(400).json({ message: 'Vui lòng nhập lý do trả lại nhiệm vụ (tối thiểu 5 ký tự).' });

    const tRes = await db.query(`SELECT * FROM dbo.DocumentProcessing WHERE TaskId = @id`, { id });
    const task = tRes.recordset[0];
    if (!task) return res.status(404).json({ message: 'Không tìm thấy nhiệm vụ.' });
    if (task.AssignedToUserId !== req.user.userId) {
      return res.status(403).json({ message: 'Chỉ người được phân công mới được trả lại nhiệm vụ.' });
    }

    await db.transaction(async (tx) => {
      await tx.query(
        `UPDATE dbo.DocumentProcessing SET Status = 'TRA_LAI', ReturnReason = @reason, UpdatedAt = SYSDATETIME() WHERE TaskId = @id`,
        { id, reason }
      );
      await tx.query(
        `INSERT INTO dbo.DocumentProcessingHistory (TaskId, ActionType, OldAssigneeId, Reason, ChangedBy)
         VALUES (@id, 'RETURN', @uid, @reason, @uid)`,
        { id, uid: req.user.userId, reason }
      );
    });

    await notifyUsers([task.AssignedByUserId], {
      type: 'TASK_RETURNED',
      title: `Nhiệm vụ #${id} bị trả lại`,
      message: `${req.user.fullName} trả lại nhiệm vụ. Lý do: ${reason}`,
      relatedEntityType: 'DOCUMENT',
      relatedEntityId: task.DocumentId,
    });

    await logAudit({
      req,
      action: 'RETURN_TASK',
      entityType: 'TASK',
      entityId: `#${id}`,
      details: `Trả lại nhiệm vụ #${id}: ${reason}`,
      severity: 'WARNING',
    });

    res.json({ message: 'Đã trả lại nhiệm vụ cho người giao.' });
  } catch (err) {
    next(err);
  }
});

// POST /api/tasks/:id/request-extension
router.post('/:id/request-extension', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const { requestedDate, reason } = req.body || {};
    if (!requestedDate || String(reason || '').trim().length < 5) {
      return res.status(400).json({ message: 'Vui lòng nhập ngày đề nghị gia hạn và lý do (tối thiểu 5 ký tự).' });
    }
    const tRes = await db.query(`SELECT * FROM dbo.DocumentProcessing WHERE TaskId = @id`, { id });
    const task = tRes.recordset[0];
    if (!task) return res.status(404).json({ message: 'Không tìm thấy nhiệm vụ.' });
    if (task.AssignedToUserId !== req.user.userId) {
      return res.status(403).json({ message: 'Chỉ người được phân công mới được đề nghị gia hạn.' });
    }

    await db.transaction(async (tx) => {
      await tx.query(
        `UPDATE dbo.DocumentProcessing
         SET ExtendedDueDate = @dt, ExtensionReason = @reason, ExtensionStatus = 'PENDING', UpdatedAt = SYSDATETIME()
         WHERE TaskId = @id`,
        { id, dt: requestedDate, reason }
      );
      await tx.query(
        `INSERT INTO dbo.DocumentProcessingHistory (TaskId, ActionType, OldDueDate, NewDueDate, Reason, ChangedBy)
         VALUES (@id, 'EXTENSION_REQ', @oldDue, @dt, @reason, @by)`,
        { id, oldDue: task.DueDate || null, dt: requestedDate, reason, by: req.user.userId }
      );
    });

    await notifyUsers([task.AssignedByUserId], {
      type: 'TASK_EXTENSION_REQUEST',
      title: `Đề nghị gia hạn nhiệm vụ #${id}`,
      message: `${req.user.fullName} đề nghị gia hạn đến ${requestedDate}: ${reason}`,
      relatedEntityType: 'DOCUMENT',
      relatedEntityId: task.DocumentId,
    });

    await logAudit({
      req,
      action: 'REQUEST_TASK_EXTENSION',
      entityType: 'TASK',
      entityId: `#${id}`,
      details: `Đề nghị gia hạn nhiệm vụ #${id} đến ${requestedDate}`,
    });

    res.json({ message: 'Đã gửi đề nghị gia hạn thời gian xử lý.' });
  } catch (err) {
    next(err);
  }
});

// POST /api/tasks/:id/review-extension
router.post('/:id/review-extension', async (req, res, next) => {
  try {
    if (req.user.roleCode !== 'LANH_DAO') {
      return res.status(403).json({ message: 'Theo ma trận phân quyền, chỉ Lãnh đạo được phê duyệt gia hạn.' });
    }
    const id = Number(req.params.id);
    const approved = Boolean(req.body?.approved);
    const tRes = await db.query(`SELECT * FROM dbo.DocumentProcessing WHERE TaskId = @id`, { id });
    const task = tRes.recordset[0];
    if (!task) return res.status(404).json({ message: 'Không tìm thấy nhiệm vụ.' });

    await db.transaction(async (tx) => {
      await tx.query(
        `UPDATE dbo.DocumentProcessing
         SET ExtensionStatus = @st,
             DueDate = CASE WHEN @ok = 1 AND ExtendedDueDate IS NOT NULL THEN ExtendedDueDate ELSE DueDate END,
             UpdatedAt = SYSDATETIME()
         WHERE TaskId = @id`,
        { id, st: approved ? 'APPROVED' : 'REJECTED', ok: approved ? 1 : 0 }
      );
      await tx.query(
        `INSERT INTO dbo.DocumentProcessingHistory (TaskId, ActionType, OldDueDate, NewDueDate, Reason, ChangedBy)
         VALUES (@id, 'EXTENSION_DECISION', @oldDue, @newDue, @reason, @by)`,
        {
          id,
          oldDue: task.DueDate || null,
          newDue: approved ? task.ExtendedDueDate : task.DueDate,
          reason: approved ? 'Phê duyệt gia hạn' : 'Từ chối gia hạn',
          by: req.user.userId,
        }
      );
    });

    await notifyUsers([task.AssignedToUserId], {
      type: 'TASK_EXTENSION_DECIDED',
      title: `Đề nghị gia hạn nhiệm vụ #${id} ${approved ? 'được chấp thuận' : 'bị từ chối'}`,
      message: `Lãnh đạo ${req.user.fullName} đã ${approved ? 'phê duyệt' : 'từ chối'} gia hạn.`,
      relatedEntityType: 'DOCUMENT',
      relatedEntityId: task.DocumentId,
    });

    await logAudit({
      req,
      action: approved ? 'APPROVE_EXTENSION' : 'REJECT_EXTENSION',
      entityType: 'TASK',
      entityId: `#${id}`,
      details: `${approved ? 'Phê duyệt' : 'Từ chối'} gia hạn nhiệm vụ #${id}`,
    });

    res.json({ message: approved ? 'Đã phê duyệt gia hạn.' : 'Đã từ chối đề nghị gia hạn.' });
  } catch (err) {
    next(err);
  }
});

// POST /api/tasks/:id/review-result
router.post('/:id/review-result', async (req, res, next) => {
  try {
    if (req.user.roleCode !== 'LANH_DAO') {
      return res.status(403).json({ message: 'Theo ma trận phân quyền, chỉ Lãnh đạo được phê duyệt kết quả xử lý.' });
    }
    const id = Number(req.params.id);
    const approved = Boolean(req.body?.approved);
    const comment = String(req.body?.comment || '').trim();
    if (!approved && comment.length < 5) {
      return res.status(400).json({ message: 'Vui lòng nhập lý do yêu cầu xử lý lại (tối thiểu 5 ký tự).' });
    }

    const tRes = await db.query(`SELECT * FROM dbo.DocumentProcessing WHERE TaskId = @id`, { id });
    const task = tRes.recordset[0];
    if (!task) return res.status(404).json({ message: 'Không tìm thấy nhiệm vụ.' });

    await db.transaction(async (tx) => {
      await tx.query(
        `UPDATE dbo.DocumentProcessing
         SET Status = @st,
             ApprovedBy = CASE WHEN @ok = 1 THEN @by ELSE NULL END,
             ApprovedAt = CASE WHEN @ok = 1 THEN SYSDATETIME() ELSE NULL END,
             ProgressPercent = CASE WHEN @ok = 1 THEN 100 ELSE 50 END,
             UpdatedAt = SYSDATETIME()
         WHERE TaskId = @id`,
        { id, st: approved ? 'DA_HOAN_THANH' : 'YEU_CAU_XU_LY_LAI', ok: approved ? 1 : 0, by: req.user.userId }
      );

      const docRes = await tx.query(`SELECT * FROM dbo.Documents WHERE DocumentId = @docId`, { docId: task.DocumentId });
      const doc = docRes.recordset[0];
      if (doc && doc.Direction === 'INCOMING') {
        if (!approved) {
          await tx.query(`UPDATE dbo.Documents SET Status = 'YEU_CAU_XU_LY_LAI', UpdatedAt = SYSDATETIME() WHERE DocumentId = @docId`, {
            docId: doc.DocumentId,
          });
          await tx.query(
            `INSERT INTO dbo.DocumentStatusHistory (DocumentId, FromStatus, ToStatus, ChangedBy, Note)
             VALUES (@docId, @from, 'YEU_CAU_XU_LY_LAI', @by, @note)`,
            { docId: doc.DocumentId, from: doc.Status, by: req.user.userId, note: comment }
          );
        } else {
          const pendingRes = await tx.query(
            `SELECT COUNT(*) AS cnt FROM dbo.DocumentProcessing WHERE DocumentId = @docId AND RoleInTask = 'CHU_TRI' AND Status <> 'DA_HOAN_THANH'`,
            { docId: doc.DocumentId }
          );
          if (Number(pendingRes.recordset[0].cnt) === 0) {
            await tx.query(
              `UPDATE dbo.Documents SET Status = 'DA_HOAN_THANH', ApprovedBy = @by, UpdatedAt = SYSDATETIME() WHERE DocumentId = @docId`,
              { docId: doc.DocumentId, by: req.user.userId }
            );
            await tx.query(
              `INSERT INTO dbo.DocumentStatusHistory (DocumentId, FromStatus, ToStatus, ChangedBy, Note)
               VALUES (@docId, @from, 'DA_HOAN_THANH', @by, @note)`,
              { docId: doc.DocumentId, from: doc.Status, by: req.user.userId, note: comment || 'Lãnh đạo xác nhận hoàn thành' }
            );
          }
        }
      }
    });

    await notifyUsers([task.AssignedToUserId], {
      type: approved ? 'TASK_APPROVED' : 'TASK_REWORK',
      title: approved ? `Kết quả nhiệm vụ #${id} đã được phê duyệt` : `Nhiệm vụ #${id} cần xử lý lại`,
      message: comment || (approved ? 'Hoàn thành đạt yêu cầu.' : 'Vui lòng rà soát và xử lý bổ sung.'),
      relatedEntityType: 'DOCUMENT',
      relatedEntityId: task.DocumentId,
    });

    await logAudit({
      req,
      action: approved ? 'APPROVE_TASK_RESULT' : 'REJECT_TASK_RESULT',
      entityType: 'TASK',
      entityId: `#${id}`,
      details: `${approved ? 'Phê duyệt hoàn thành' : 'Yêu cầu xử lý lại'} nhiệm vụ #${id}`,
    });

    res.json({ message: approved ? 'Đã phê duyệt hoàn thành nhiệm vụ.' : 'Đã trả kết quả yêu cầu xử lý lại.' });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
