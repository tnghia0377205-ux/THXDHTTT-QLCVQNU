const jwt = require('jsonwebtoken');
const db = require('../config/db');

const MUST_CHANGE_ALLOWLIST = new Set([
  '/api/auth/me',
  '/api/auth/change-password',
  '/api/auth/logout',
  '/api/auth/logout-all',
]);

async function authenticate(req, res, next) {
  const authHeader = req.headers.authorization || '';
  let token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

  // Cho phép EventSource (SSE) truyền access token qua header hoặc query riêng cho /notifications/stream
  if (!token && req.path === '/stream' && req.baseUrl === '/api/notifications' && req.query?.token) {
    token = String(req.query.token).trim();
  }

  if (!token) {
    return res.status(401).json({ message: 'Vui lòng đăng nhập để tiếp tục.' });
  }

  let payload;
  try {
    payload = jwt.verify(token, process.env.JWT_ACCESS_SECRET);
  } catch {
    return res.status(401).json({ message: 'Phiên xác thực không hợp lệ hoặc đã hết hạn.' });
  }

  try {
    const userRes = await db.query(
      `SELECT u.UserId, u.StaffCode, u.Username, u.FullName, u.Email, u.Phone,
              u.Position, u.DepartmentId, u.RoleCode, u.IsActive, u.AccountStatus,
              u.MustChangePassword, u.MfaEnabled, u.EmailVerified, u.PhoneVerified,
              d.Name AS DepartmentName, d.Code AS DepartmentCode
       FROM dbo.Users u
       LEFT JOIN dbo.Departments d ON d.DepartmentId = u.DepartmentId
       WHERE u.UserId = @userId`,
      { userId: payload.userId }
    );

    const user = userRes.recordset[0];
    if (!user || !user.IsActive || user.AccountStatus === 'DISABLED') {
      return res.status(401).json({ message: 'Tài khoản không tồn tại hoặc đã bị vô hiệu hóa.' });
    }

    if (payload.sid) {
      const sessRes = await db.query(
        `SELECT SessionId, IsRevoked, ExpiresAt FROM dbo.UserSessions WHERE SessionId = @sid AND UserId = @userId`,
        { sid: payload.sid, userId: user.UserId }
      );
      const sess = sessRes.recordset[0];
      if (!sess || sess.IsRevoked || new Date(sess.ExpiresAt) < new Date()) {
        return res.status(401).json({ message: 'Phiên đăng nhập đã hết hạn hoặc bị thu hồi.' });
      }
    }

    // Load granular RBAC permissions from Roles / RolePermissions / UserRoles
    const permRes = await db.query(
      `SELECT DISTINCT p.Code
       FROM dbo.Permissions p
       JOIN dbo.RolePermissions rp ON rp.PermissionId = p.PermissionId
       JOIN dbo.Roles r ON r.RoleId = rp.RoleId
       LEFT JOIN dbo.UserRoles ur ON ur.RoleCode = r.Code AND ur.UserId = @userId
       WHERE r.Code = @primaryRole OR ur.UserId IS NOT NULL`,
      { userId: user.UserId, primaryRole: user.RoleCode }
    );
    const permissions = new Set(permRes.recordset.map((r) => r.Code));

    // Load active time-bounded Delegations to this user
    const delRes = await db.query(
      `SELECT DelegationId, FromUserId, ScopeDepartmentId, PermissionsCsv
       FROM dbo.Delegations
       WHERE ToUserId = @userId AND IsActive = 1 AND StartDate <= SYSDATETIME() AND EndDate >= SYSDATETIME()`,
      { userId: user.UserId }
    );
    const delegations = delRes.recordset;
    for (const del of delegations) {
      String(del.PermissionsCsv || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .forEach((p) => permissions.add(p));
    }

    req.user = {
      userId: user.UserId,
      staffCode: user.StaffCode,
      username: user.Username,
      fullName: user.FullName,
      email: user.Email,
      phone: user.Phone,
      position: user.Position,
      departmentId: user.DepartmentId,
      departmentName: user.DepartmentName,
      departmentCode: user.DepartmentCode,
      roleCode: user.RoleCode,
      accountStatus: user.AccountStatus,
      mustChangePassword: Boolean(user.MustChangePassword),
      mfaEnabled: Boolean(user.MfaEnabled),
      emailVerified: Boolean(user.EmailVerified),
      phoneVerified: Boolean(user.PhoneVerified),
      permissions: [...permissions],
      delegations,
      sid: payload.sid || null,
    };

    // Bắt buộc đổi mật khẩu lần đầu tại Backend (chặn mọi API nghiệp vụ nếu chưa đổi)
    const fullEndpoint = `${req.baseUrl}${req.path}`;
    if (req.user.mustChangePassword && !MUST_CHANGE_ALLOWLIST.has(fullEndpoint)) {
      return res.status(403).json({
        code: 'MUST_CHANGE_PASSWORD',
        message: 'Tài khoản bắt buộc đổi mật khẩu lần đầu trước khi sử dụng hệ thống.',
      });
    }

    next();
  } catch (err) {
    next(err);
  }
}

module.exports = { authenticate };
