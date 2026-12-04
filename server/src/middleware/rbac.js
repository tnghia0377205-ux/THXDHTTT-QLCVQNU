const db = require('../config/db');
const { logAudit, logSecurityEvent } = require('../services/auditService');

function requireRole(...allowedRoles) {
  return async (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ message: 'Chưa xác thực người dùng.' });
    }
    if (!allowedRoles.includes(req.user.roleCode)) {
      await logAudit({
        req,
        action: 'UNAUTHORIZED_ACCESS',
        entityType: 'ENDPOINT',
        entityId: req.originalUrl,
        details: `Vai trò [${req.user.roleCode}] truy cập trái quyền vào ${req.method} ${req.originalUrl}`,
        result: 'FAILED',
        severity: 'CRITICAL',
      });
      await logSecurityEvent({
        userId: req.user.userId,
        eventType: 'UNAUTHORIZED_ENDPOINT_ACCESS',
        severity: 'HIGH',
        ipAddress: req.clientIp,
        details: `${req.user.username} (${req.user.roleCode}) attempted ${req.method} ${req.originalUrl}`,
      });
      return res.status(403).json({
        message: 'Bạn không có quyền truy cập chức năng này.',
      });
    }
    next();
  };
}

function requirePermission(...permCodes) {
  return async (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ message: 'Chưa xác thực người dùng.' });
    }
    const userPerms = new Set(req.user.permissions || []);
    const hasAny = permCodes.some((p) => userPerms.has(p));
    if (!hasAny) {
      await logAudit({
        req,
        action: 'PERMISSION_DENIED',
        entityType: 'ENDPOINT',
        entityId: req.originalUrl,
        details: `Thiếu quyền [${permCodes.join(', ')}] khi gọi ${req.method} ${req.originalUrl}`,
        result: 'FAILED',
        severity: 'HIGH',
      });
      return res.status(403).json({
        message: 'Tài khoản không được cấp quyền thực hiện thao tác nghiệp vụ này.',
      });
    }
    next();
  };
}

// RBAC + ABAC kiểm tra quyền truy cập đối tượng công văn (vai trò + đơn vị + nhiệm vụ + độ mật + ủy quyền)
async function canAccessDocument(user, doc) {
  if (!user || !doc) return false;

  const taskRes = await db.query(
    `SELECT TOP 1 TaskId FROM dbo.DocumentProcessing WHERE DocumentId = @docId AND AssignedToUserId = @userId`,
    { docId: doc.DocumentId, userId: user.userId }
  );
  const isAssigned = taskRes.recordset.length > 0;

  if (doc.CreatedBy === user.userId || isAssigned) return true;

  // Kiểm tra ủy quyền Lãnh đạo còn hiệu lực theo phạm vi đơn vị
  const hasDelegatedScope = (user.delegations || []).some(
    (del) => !del.ScopeDepartmentId || del.ScopeDepartmentId === doc.DepartmentId || del.ScopeDepartmentId === doc.AssignedUnitId
  );

  // TUYET_MAT: Chỉ người tạo, người được giao trực tiếp hoặc LANH_DAO cấp cao
  if (doc.Confidentiality === 'TUYET_MAT') {
    return user.roleCode === 'LANH_DAO';
  }

  // ADMIN kỹ thuật: KHÔNG mặc nhiên đọc tài liệu MẬT / TỐI MẬT / TUYỆT MẬT
  if (user.roleCode === 'ADMIN') {
    return doc.Confidentiality === 'THUONG';
  }

  if (user.roleCode === 'LANH_DAO' || hasDelegatedScope) {
    return true;
  }

  if (user.roleCode === 'VAN_THU') {
    if (doc.Confidentiality === 'TOI_MAT') {
      return doc.DepartmentId === user.departmentId;
    }
    return true;
  }

  if (user.roleCode === 'CHUYEN_VIEN') {
    if (doc.Confidentiality !== 'THUONG') return false;
    if (doc.DepartmentId === user.departmentId || doc.AssignedUnitId === user.departmentId) return true;
    if (doc.Direction === 'OUTGOING' && ['DA_PHAT_HANH', 'LUU_TRU'].includes(doc.Status)) return true;
    return false;
  }

  return false;
}

module.exports = { requireRole, requirePermission, canAccessDocument };
