const express = require('express');
const { z } = require('zod');
const db = require('../config/db');
const { authenticate } = require('../middleware/auth');
const { requireRole } = require('../middleware/rbac');
const { validateBody } = require('../middleware/validate');
const { logAudit } = require('../services/auditService');

const router = express.Router();
router.use(authenticate);

// GET /api/departments
router.get('/', async (_req, res, next) => {
  try {
    const r = await db.query(
      `SELECT d.*, p.Name AS ParentName, h.FullName AS HeadName,
              (SELECT COUNT(*) FROM dbo.Users u WHERE u.DepartmentId = d.DepartmentId AND u.IsActive = 1) AS StaffCount,
              CASE
                WHEN d.IsCentralDocHub = 1 THEN (SELECT COUNT(*) FROM dbo.Documents doc WHERE doc.IsDeleted = 0)
                ELSE (SELECT COUNT(*) FROM dbo.Documents doc WHERE doc.IsDeleted = 0 AND (doc.DepartmentId = d.DepartmentId OR doc.AssignedUnitId = d.DepartmentId))
              END AS DocumentCount,
              CASE
                WHEN d.IsCentralDocHub = 1 THEN (SELECT COUNT(*) FROM dbo.Documents doc WHERE doc.IsDeleted = 0 AND doc.Direction = 'INCOMING')
                ELSE (SELECT COUNT(*) FROM dbo.Documents doc WHERE doc.IsDeleted = 0 AND doc.Direction = 'INCOMING' AND (doc.DepartmentId = d.DepartmentId OR doc.AssignedUnitId = d.DepartmentId))
              END AS IncomingDocCount,
              CASE
                WHEN d.IsCentralDocHub = 1 THEN (SELECT COUNT(*) FROM dbo.Documents doc WHERE doc.IsDeleted = 0 AND doc.Direction = 'OUTGOING')
                ELSE (SELECT COUNT(*) FROM dbo.Documents doc WHERE doc.IsDeleted = 0 AND doc.Direction = 'OUTGOING' AND (doc.DepartmentId = d.DepartmentId OR doc.AssignedUnitId = d.DepartmentId))
              END AS OutgoingDocCount,
              (SELECT COUNT(*) FROM dbo.DocumentProcessing dp JOIN dbo.Users u2 ON u2.UserId = dp.AssignedToUserId WHERE u2.DepartmentId = d.DepartmentId AND dp.Status NOT IN ('DA_HOAN_THANH', 'TRA_LAI', 'DA_HUY')) AS ActiveTaskCount
       FROM dbo.Departments d
       LEFT JOIN dbo.Departments p ON p.DepartmentId = d.ParentId
       LEFT JOIN dbo.Users h ON h.UserId = d.HeadUserId
       ORDER BY d.IsActive DESC, d.IsCentralDocHub DESC, d.DepartmentId ASC`
    );
    res.json({ departments: r.recordset });
  } catch (err) {
    next(err);
  }
});

const deptSchema = z.object({
  code: z.string().trim().min(2, 'Mã đơn vị tối thiểu 2 ký tự').max(30),
  name: z.string().trim().min(2, 'Tên đơn vị tối thiểu 2 ký tự').max(200),
  unitType: z.enum(['Ban Giám hiệu', 'Phòng ban', 'Khoa', 'Trung tâm']),
  parentId: z.coerce.number().int().positive().optional().nullable(),
  headUserId: z.coerce.number().int().positive().optional().nullable(),
  isCentralDocHub: z.boolean().optional(),
  roleDescription: z.string().trim().max(300).optional().nullable(),
});

// POST /api/departments (ADMIN)
router.post('/', requireRole('ADMIN'), validateBody(deptSchema), async (req, res, next) => {
  try {
    const d = req.validatedBody;
    const code = d.code.toUpperCase();
    const dup = await db.query(`SELECT DepartmentId FROM dbo.Departments WHERE UPPER(Code) = @code`, { code });
    if (dup.recordset.length > 0) {
      return res.status(409).json({ message: `Mã đơn vị "${code}" đã tồn tại.` });
    }

    const ins = await db.query(
      `INSERT INTO dbo.Departments (Code, Name, UnitType, ParentId, HeadUserId, IsCentralDocHub, RoleDescription)
       OUTPUT INSERTED.*
       VALUES (@code, @name, @unitType, @parentId, @headUserId, @hub, @desc)`,
      {
        code,
        name: d.name,
        unitType: d.unitType,
        parentId: d.parentId || null,
        headUserId: d.headUserId || null,
        hub: d.isCentralDocHub ? 1 : 0,
        desc: d.roleDescription || null,
      }
    );

    await logAudit({
      req,
      action: 'CREATE_DEPARTMENT',
      entityType: 'DEPARTMENT',
      entityId: `#${ins.recordset[0].DepartmentId}`,
      details: `Tạo đơn vị [${code}] ${d.name}`,
      afterData: ins.recordset[0],
    });

    res.status(201).json({ message: 'Thêm đơn vị thành công.', department: ins.recordset[0] });
  } catch (err) {
    next(err);
  }
});

// PUT /api/departments/:id (ADMIN)
router.put('/:id', requireRole('ADMIN'), validateBody(deptSchema), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const d = req.validatedBody;
    const code = d.code.toUpperCase();

    const oldRes = await db.query(`SELECT * FROM dbo.Departments WHERE DepartmentId = @id`, { id });
    if (!oldRes.recordset[0]) return res.status(404).json({ message: 'Không tìm thấy đơn vị.' });

    const dup = await db.query(
      `SELECT DepartmentId FROM dbo.Departments WHERE UPPER(Code) = @code AND DepartmentId <> @id`,
      { code, id }
    );
    if (dup.recordset.length > 0) {
      return res.status(409).json({ message: `Mã đơn vị "${code}" đã tồn tại.` });
    }

    await db.query(
      `UPDATE dbo.Departments
       SET Code = @code, Name = @name, UnitType = @unitType, ParentId = @parentId, HeadUserId = @headUserId,
           IsCentralDocHub = COALESCE(@hub, IsCentralDocHub),
           RoleDescription = COALESCE(@desc, RoleDescription),
           UpdatedAt = SYSDATETIME()
       WHERE DepartmentId = @id`,
      {
        id,
        code,
        name: d.name,
        unitType: d.unitType,
        parentId: d.parentId && d.parentId !== id ? d.parentId : null,
        headUserId: d.headUserId || null,
        hub: d.isCentralDocHub === undefined ? null : d.isCentralDocHub ? 1 : 0,
        desc: d.roleDescription === undefined ? null : d.roleDescription,
      }
    );

    await logAudit({
      req,
      action: 'UPDATE_DEPARTMENT',
      entityType: 'DEPARTMENT',
      entityId: `#${id}`,
      details: `Cập nhật đơn vị [${code}] ${d.name}`,
      beforeData: oldRes.recordset[0],
      afterData: d,
    });

    res.json({ message: 'Cập nhật đơn vị thành công.' });
  } catch (err) {
    next(err);
  }
});

// POST /api/departments/:id/deactivate (ADMIN - Bảo toàn dữ liệu lịch sử)
router.post('/:id/deactivate', requireRole('ADMIN'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const mergeIntoId = req.body?.mergeIntoDepartmentId ? Number(req.body.mergeIntoDepartmentId) : null;
    if (mergeIntoId === id) {
      return res.status(400).json({ message: 'Không thể sáp nhập đơn vị vào chính nó.' });
    }

    const oldRes = await db.query(`SELECT * FROM dbo.Departments WHERE DepartmentId = @id`, { id });
    if (!oldRes.recordset[0]) return res.status(404).json({ message: 'Không tìm thấy đơn vị.' });
    if (oldRes.recordset[0].IsCentralDocHub) {
      return res.status(400).json({ message: 'Không thể vô hiệu hóa đơn vị đầu mối quản lý toàn bộ công văn.' });
    }

    await db.transaction(async (tx) => {
      await tx.query(
        `UPDATE dbo.Departments SET IsActive = 0, MergedIntoDepartmentId = @mergeId, UpdatedAt = SYSDATETIME() WHERE DepartmentId = @id`,
        { id, mergeId: mergeIntoId }
      );
      if (mergeIntoId) {
        await tx.query(`UPDATE dbo.Users SET DepartmentId = @mergeId, UpdatedAt = SYSDATETIME() WHERE DepartmentId = @id`, {
          id,
          mergeId: mergeIntoId,
        });
      }
    });

    await logAudit({
      req,
      action: mergeIntoId ? 'MERGE_DEPARTMENT' : 'DEACTIVATE_DEPARTMENT',
      entityType: 'DEPARTMENT',
      entityId: `#${id}`,
      details: mergeIntoId
        ? `Sáp nhập đơn vị #${id} vào đơn vị #${mergeIntoId} (bảo toàn lịch sử)`
        : `Vô hiệu hóa đơn vị #${id} (bảo toàn lịch sử)`,
      severity: 'WARNING',
    });

    res.json({ message: mergeIntoId ? 'Đã sáp nhập đơn vị và bảo toàn dữ liệu lịch sử.' : 'Đã vô hiệu hóa đơn vị.' });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/departments/:id (ADMIN - Xóa vĩnh viễn đơn vị khi không còn dữ liệu ràng buộc)
router.delete('/:id', requireRole('ADMIN'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ message: 'ID đơn vị không hợp lệ.' });
    }

    const oldRes = await db.query(`SELECT * FROM dbo.Departments WHERE DepartmentId = @id`, { id });
    const dept = oldRes.recordset[0];
    if (!dept) return res.status(404).json({ message: 'Không tìm thấy đơn vị.' });
    if (dept.IsCentralDocHub) {
      return res.status(400).json({ message: 'Không thể xóa đơn vị đầu mối quản lý toàn bộ công văn.' });
    }

    const refRes = await db.query(
      `SELECT
        (SELECT COUNT(*) FROM dbo.Users WHERE DepartmentId = @id) AS UserCount,
        (SELECT COUNT(*) FROM dbo.Departments WHERE ParentId = @id) AS ChildDeptCount,
        (SELECT COUNT(*) FROM dbo.Documents WHERE DepartmentId = @id OR AssignedUnitId = @id) AS DocCount,
        (SELECT COUNT(*) FROM dbo.DocumentRecipients WHERE DepartmentId = @id) AS RecipientCount,
        (SELECT COUNT(*) FROM dbo.Delegations WHERE ScopeDepartmentId = @id) AS DelegationCount`,
      { id }
    );
    const refs = refRes.recordset[0] || {};
    const blockers = [
      refs.UserCount > 0 && `${refs.UserCount} tài khoản cán bộ`,
      refs.ChildDeptCount > 0 && `${refs.ChildDeptCount} đơn vị trực thuộc`,
      refs.DocCount + refs.RecipientCount > 0 && `${refs.DocCount + refs.RecipientCount} công văn/văn bản liên quan`,
      refs.DelegationCount > 0 && `${refs.DelegationCount} ủy quyền phạm vi đơn vị`,
    ].filter(Boolean);

    if (blockers.length > 0) {
      return res.status(409).json({
        message: `Không thể xóa đơn vị "${dept.Name}" vì vẫn còn: ${blockers.join(', ')}. Vui lòng chuyển dữ liệu trước hoặc dùng chức năng Sáp nhập / Ngưng.`,
      });
    }

    await db.transaction(async (tx) => {
      await tx.query(`UPDATE dbo.StaffRegistry SET DepartmentId = NULL WHERE DepartmentId = @id`, { id });
      await tx.query(`UPDATE dbo.Departments SET MergedIntoDepartmentId = NULL WHERE MergedIntoDepartmentId = @id`, { id });
      await tx.query(`UPDATE dbo.DepartmentHistory SET OldDepartmentId = NULL WHERE OldDepartmentId = @id`, { id });
      await tx.query(`UPDATE dbo.DepartmentHistory SET NewDepartmentId = NULL WHERE NewDepartmentId = @id`, { id });
      await tx.query(`DELETE FROM dbo.Departments WHERE DepartmentId = @id`, { id });
    });

    await logAudit({
      req,
      action: 'DELETE_DEPARTMENT',
      entityType: 'DEPARTMENT',
      entityId: `#${id}`,
      details: `Xóa vĩnh viễn đơn vị ${dept.Code} - ${dept.Name}`,
      severity: 'WARNING',
    });

    res.json({ message: `Đã xóa vĩnh viễn đơn vị "${dept.Name}".` });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
