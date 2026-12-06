const express = require('express');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { z } = require('zod');

const db = require('../config/db');
const { authenticate } = require('../middleware/auth');
const { requireRole, requirePermission } = require('../middleware/rbac');
const { validateBody } = require('../middleware/validate');
const { logAudit } = require('../services/auditService');
const { sendAccountCredentialsEmail } = require('../services/emailService');

const router = express.Router();

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

// Chuẩn hóa số điện thoại về định dạng quốc tế E.164 (VD: +84914100201)
function normalizePhoneE164(phone) {
  let cleaned = String(phone || '').trim().replace(/[\s\-().]/g, '');
  if (cleaned.startsWith('0')) {
    cleaned = '+84' + cleaned.slice(1);
  } else if (cleaned.startsWith('84') && !cleaned.startsWith('+')) {
    cleaned = '+' + cleaned;
  } else if (!cleaned.startsWith('+')) {
    cleaned = '+' + cleaned;
  }
  return cleaned;
}

function generateUsernameFromStaffCode(staffCode) {
  return String(staffCode || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_.-]/g, '_');
}

function generateSecureInitialPassword() {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const special = '@#$%&*!';
  const pick = (pool) => pool[crypto.randomInt(0, pool.length)];
  const chars = [pick(upper), pick(lower), pick(digits), pick(special)];
  const all = upper + lower + digits + special;
  for (let i = 0; i < 8; i++) chars.push(pick(all));
  return chars.sort(() => crypto.randomInt(-1, 2)).join('');
}

// Danh sách cán bộ rút gọn cho Lãnh đạo / Văn thư phân công
router.get('/directory', authenticate, async (req, res, next) => {
  try {
    const r = await db.query(
      `SELECT u.UserId, u.StaffCode, u.Username, u.FullName, u.Position, u.RoleCode, u.DepartmentId, d.Name AS DepartmentName
       FROM dbo.Users u
       LEFT JOIN dbo.Departments d ON d.DepartmentId = u.DepartmentId
       WHERE u.IsActive = 1 AND u.AccountStatus <> 'DISABLED'
       ORDER BY d.Name, u.FullName`
    );
    res.json({ users: r.recordset });
  } catch (err) {
    next(err);
  }
});

// Toàn bộ API quản trị tài khoản dưới đây CHỈ ADMIN
router.use(authenticate, requireRole('ADMIN'), requirePermission('USER_MANAGE'));

// GET /api/users/staff-registry (Danh sách nhân sự chính thức để đối chiếu mã cán bộ)
router.get('/staff-registry', async (_req, res, next) => {
  try {
    const r = await db.query(
      `SELECT s.*, d.Name AS DepartmentName,
              CASE WHEN u.UserId IS NOT NULL THEN 1 ELSE 0 END AS HasAccount
       FROM dbo.StaffRegistry s
       LEFT JOIN dbo.Departments d ON d.DepartmentId = s.DepartmentId
       LEFT JOIN dbo.Users u ON u.StaffCode = s.StaffCode
       ORDER BY HasAccount ASC, s.StaffCode ASC`
    );
    res.json({ staff: r.recordset });
  } catch (err) {
    next(err);
  }
});

// GET /api/users/sessions/all (Admin giám sát phiên đăng nhập toàn hệ thống)
router.get('/sessions/all', async (_req, res, next) => {
  try {
    const r = await db.query(
      `SELECT TOP 100 s.SessionId, s.UserId, s.DeviceInfo, s.IpAddress, s.IsRevoked, s.ExpiresAt, s.CreatedAt, s.LastUsedAt,
              u.Username, u.FullName, u.RoleCode
       FROM dbo.UserSessions s
       JOIN dbo.Users u ON u.UserId = s.UserId
       ORDER BY s.IsRevoked ASC, s.LastUsedAt DESC`
    );
    res.json({ sessions: r.recordset });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/users/sessions/:sessionId (Admin thu hồi phiên của tài khoản vi phạm)
router.delete('/sessions/:sessionId', async (req, res, next) => {
  try {
    await db.query(`UPDATE dbo.UserSessions SET IsRevoked = 1 WHERE SessionId = @sid`, { sid: req.params.sessionId });
    await logAudit({
      req,
      action: 'ADMIN_REVOKE_SESSION',
      entityType: 'SESSION',
      entityId: req.params.sessionId,
      details: `Quản trị viên thu hồi phiên đăng nhập ${req.params.sessionId}`,
      severity: 'WARNING',
    });
    res.json({ message: 'Đã thu hồi phiên đăng nhập.' });
  } catch (err) {
    next(err);
  }
});

// GET /api/users
router.get('/', async (req, res, next) => {
  try {
    const search = req.query.search ? `%${String(req.query.search).trim()}%` : null;
    const role = req.query.role || null;
    const r = await db.query(
      `SELECT u.UserId, u.StaffCode, u.Username, u.FullName, u.Email, u.Phone,
              u.EmailVerified, u.PhoneVerified, u.Position, u.DepartmentId,
              d.Name AS DepartmentName, d.Code AS DepartmentCode,
              u.RoleCode, u.AccountStatus, u.MfaEnabled, u.MustChangePassword, u.FailedLoginAttempts,
              u.LockedUntil, u.IsActive, u.LastLoginAt, u.CreatedAt
       FROM dbo.Users u
       LEFT JOIN dbo.Departments d ON d.DepartmentId = u.DepartmentId
       WHERE (@search IS NULL OR u.Username LIKE @search OR u.FullName LIKE @search OR u.StaffCode LIKE @search OR u.Email LIKE @search OR u.Phone LIKE @search)
         AND (@role IS NULL OR u.RoleCode = @role)
       ORDER BY u.UserId ASC`,
      { search, role }
    );
    res.json({ users: r.recordset });
  } catch (err) {
    next(err);
  }
});

const createUserSchema = z.object({
  staffCode: z.string().trim().min(3, 'Mã cán bộ tối thiểu 3 ký tự').max(30),
  fullName: z.string().trim().min(2, 'Họ tên tối thiểu 2 ký tự').max(150),
  email: z.string().trim().email('Email không hợp lệ'),
  phone: z.string().trim().min(9, 'Số điện thoại không hợp lệ').max(20),
  position: z.string().trim().max(120).optional().nullable(),
  departmentId: z.coerce.number().int().positive('Vui lòng chọn đơn vị công tác'),
  roleCode: z.enum(['ADMIN', 'VAN_THU', 'LANH_DAO', 'CHUYEN_VIEN']),
  syncStaffRegistry: z.boolean().optional(),
});

// POST /api/users (Cấp tài khoản nội bộ + kiểm tra StaffRegistry + sinh mật khẩu ngẫu nhiên)
router.post('/', validateBody(createUserSchema), async (req, res, next) => {
  try {
    const data = req.validatedBody;
    const staffCode = data.staffCode.toUpperCase();
    const username = generateUsernameFromStaffCode(staffCode);
    const email = normalizeEmail(data.email);
    const phone = normalizePhoneE164(data.phone);

    if (!/^\+[1-9]\d{8,14}$/.test(phone)) {
      return res.status(400).json({ message: 'Số điện thoại không đúng chuẩn E.164 (VD: 0914100205 hoặc +84914100205).' });
    }

    // Đối chiếu mã cán bộ với danh sách nhân sự chính thức StaffRegistry
    const regRes = await db.query(`SELECT * FROM dbo.StaffRegistry WHERE UPPER(StaffCode) = @code`, { code: staffCode });
    if (regRes.recordset.length === 0) {
      if (!data.syncStaffRegistry) {
        return res.status(400).json({
          code: 'STAFF_NOT_IN_REGISTRY',
          message: `Mã cán bộ "${staffCode}" chưa có trong danh sách nhân sự chính thức QNU (StaffRegistry). Vui lòng xác nhận bổ sung nhân sự trước khi cấp tài khoản.`,
        });
      }
      await db.query(
        `INSERT INTO dbo.StaffRegistry (StaffCode, FullName, DepartmentId, Position, OfficialEmail, OfficialPhone, IsEligible)
         VALUES (@code, @name, @did, @pos, @email, @phone, 1)`,
        { code: staffCode, name: data.fullName, did: data.departmentId, pos: data.position || null, email, phone }
      );
    } else if (!regRes.recordset[0].IsEligible) {
      return res.status(400).json({ message: `Cán bộ "${staffCode}" không đủ điều kiện cấp tài khoản.` });
    }

    // Kiểm tra trùng lặp (kể cả tài khoản đã bị khóa/vô hiệu hóa để tránh tái sử dụng định danh tùy tiện)
    const dup = await db.query(
      `SELECT UserId, StaffCode, Username, Email, Phone FROM dbo.Users
       WHERE UPPER(StaffCode) = @staffCode OR LOWER(Username) = @username OR LOWER(Email) = @email OR Phone = @phone`,
      { staffCode, username, email, phone }
    );
    if (dup.recordset.length > 0) {
      const hit = dup.recordset[0];
      if (hit.StaffCode.toUpperCase() === staffCode)
        return res.status(409).json({ message: `Mã cán bộ "${staffCode}" đã có tài khoản.` });
      if (hit.Username.toLowerCase() === username)
        return res.status(409).json({ message: `Tên đăng nhập "${username}" đã tồn tại.` });
      if (hit.Email.toLowerCase() === email)
        return res.status(409).json({ message: `Email "${email}" đã được gán cho cán bộ khác.` });
      return res.status(409).json({ message: `Số điện thoại "${phone}" đã được gán cho cán bộ khác.` });
    }

    // Sinh mật khẩu khởi tạo ngẫu nhiên mật mã (loại bỏ mật khẩu mặc định cố định)
    const generatedPassword = generateSecureInitialPassword();
    const passwordHash = await bcrypt.hash(generatedPassword, 10);

    const created = await db.transaction(async (tx) => {
      const ins = await tx.query(
        `INSERT INTO dbo.Users (
           StaffCode, Username, PasswordHash, FullName, Email, Phone,
           Position, DepartmentId, RoleCode, AccountStatus, MustChangePassword, IsActive
         )
         OUTPUT INSERTED.UserId, INSERTED.StaffCode, INSERTED.Username, INSERTED.FullName, INSERTED.Email, INSERTED.Phone, INSERTED.RoleCode
         VALUES (
           @staffCode, @username, @passwordHash, @fullName, @email, @phone,
           @position, @departmentId, @roleCode, 'PENDING_ACTIVATION', 1, 1
         )`,
        {
          staffCode,
          username,
          passwordHash,
          fullName: data.fullName,
          email,
          phone,
          position: data.position || null,
          departmentId: data.departmentId,
          roleCode: data.roleCode,
        }
      );
      const newUser = ins.recordset[0];
      await tx.query(`INSERT INTO dbo.UserRoles (UserId, RoleCode, AssignedBy) VALUES (@uid, @roleCode, @by)`, {
        uid: newUser.UserId,
        roleCode: data.roleCode,
        by: req.user.userId,
      });
      await tx.query(
        `INSERT INTO dbo.DepartmentHistory (UserId, OldDepartmentId, NewDepartmentId, OldPosition, NewPosition, OldRoleCode, NewRoleCode, Reason, ChangedBy)
         VALUES (@uid, NULL, @did, NULL, @pos, NULL, @roleCode, N'Cấp tài khoản nội bộ theo StaffRegistry', @by)`,
        { uid: newUser.UserId, did: data.departmentId, pos: data.position || null, roleCode: data.roleCode, by: req.user.userId }
      );
      return newUser;
    });

    await logAudit({
      req,
      action: 'CREATE_USER',
      entityType: 'USER',
      entityId: `#${created.UserId}`,
      details: `Cấp tài khoản [${created.Username}] (${created.StaffCode}) - Vai trò [${created.RoleCode}]`,
      afterData: created,
    });

    const emailDelivery = await sendAccountCredentialsEmail({
      user: created,
      rawPassword: generatedPassword,
      isReset: false,
      sentByUserId: req.user.userId,
    });

    await logAudit({
      req,
      action: 'SEND_ACCOUNT_EMAIL',
      entityType: 'USER',
      entityId: `#${created.UserId}`,
      details: `Gửi email thông tin tài khoản tới ${created.Email}: ${emailDelivery.status}`,
      result: emailDelivery.sent ? 'SUCCESS' : 'FAILED',
      severity: emailDelivery.sent ? 'INFO' : 'WARNING',
    });

    res.status(201).json({
      message: `Cấp tài khoản thành công. Username: ${created.Username}. Bắt buộc đổi mật khẩu khi đăng nhập lần đầu.`,
      user: created,
      oneTimeInitialPassword: generatedPassword,
      emailDelivery,
    });
  } catch (err) {
    next(err);
  }
});

const updateUserSchema = z.object({
  fullName: z.string().trim().min(2).max(150),
  email: z.string().trim().email(),
  phone: z.string().trim().min(9).max(20),
  position: z.string().trim().max(120).optional().nullable(),
  departmentId: z.coerce.number().int().positive(),
  roleCode: z.enum(['ADMIN', 'VAN_THU', 'LANH_DAO', 'CHUYEN_VIEN']),
  changeReason: z.string().trim().max(300).optional(),
});

// PUT /api/users/:id
router.put('/:id', validateBody(updateUserSchema), async (req, res, next) => {
  try {
    const targetId = Number(req.params.id);
    const data = req.validatedBody;
    const email = normalizeEmail(data.email);
    const phone = normalizePhoneE164(data.phone);

    if (!/^\+[1-9]\d{8,14}$/.test(phone)) {
      return res.status(400).json({ message: 'Số điện thoại không đúng chuẩn E.164.' });
    }

    const oldRes = await db.query(`SELECT * FROM dbo.Users WHERE UserId = @id`, { id: targetId });
    const oldUser = oldRes.recordset[0];
    if (!oldUser) return res.status(404).json({ message: 'Không tìm thấy tài khoản.' });

    const dup = await db.query(
      `SELECT UserId, Email, Phone FROM dbo.Users WHERE UserId <> @id AND (LOWER(Email) = @email OR Phone = @phone)`,
      { id: targetId, email, phone }
    );
    if (dup.recordset.length > 0) {
      return res.status(409).json({ message: 'Email hoặc số điện thoại đã thuộc về tài khoản khác.' });
    }

    const emailChanged = oldUser.Email.toLowerCase() !== email;
    const phoneChanged = oldUser.Phone !== phone;
    const roleChanged = oldUser.RoleCode !== data.roleCode;

    await db.transaction(async (tx) => {
      await tx.query(
        `UPDATE dbo.Users
         SET FullName = @fullName, Email = @email, Phone = @phone,
             EmailVerified = CASE WHEN @eChg = 1 THEN 0 ELSE EmailVerified END,
             PhoneVerified = CASE WHEN @pChg = 1 THEN 0 ELSE PhoneVerified END,
             Position = @position, DepartmentId = @departmentId, RoleCode = @roleCode,
             UpdatedAt = SYSDATETIME()
         WHERE UserId = @id`,
        {
          id: targetId,
          fullName: data.fullName,
          email,
          phone,
          eChg: emailChanged ? 1 : 0,
          pChg: phoneChanged ? 1 : 0,
          position: data.position || null,
          departmentId: data.departmentId,
          roleCode: data.roleCode,
        }
      );

      if (oldUser.DepartmentId !== data.departmentId || oldUser.Position !== (data.position || null) || roleChanged) {
        await tx.query(
          `INSERT INTO dbo.DepartmentHistory (UserId, OldDepartmentId, NewDepartmentId, OldPosition, NewPosition, OldRoleCode, NewRoleCode, Reason, ChangedBy)
           VALUES (@uid, @oldD, @newD, @oldP, @newP, @oldR, @newR, @reason, @by)`,
          {
            uid: targetId,
            oldD: oldUser.DepartmentId,
            newD: data.departmentId,
            oldP: oldUser.Position,
            newP: data.position || null,
            oldR: oldUser.RoleCode,
            newR: data.roleCode,
            reason: data.changeReason || 'Cập nhật đơn vị / chức vụ / phân quyền',
            by: req.user.userId,
          }
        );
      }

      if (roleChanged) {
        await tx.query(`DELETE FROM dbo.UserRoles WHERE UserId = @uid`, { uid: targetId });
        await tx.query(`INSERT INTO dbo.UserRoles (UserId, RoleCode, AssignedBy) VALUES (@uid, @r, @by)`, {
          uid: targetId,
          r: data.roleCode,
          by: req.user.userId,
        });
        // Thu hồi phiên khi thay đổi quyền quan trọng (Section II.1)
        await tx.query(`UPDATE dbo.UserSessions SET IsRevoked = 1 WHERE UserId = @uid`, { uid: targetId });
      }
    });

    await logAudit({
      req,
      action: 'UPDATE_USER',
      entityType: 'USER',
      entityId: `#${targetId}`,
      details: `Cập nhật thông tin tài khoản ${oldUser.Username}${roleChanged ? ' (đã đổi vai trò & thu hồi phiên)' : ''}`,
      beforeData: { DepartmentId: oldUser.DepartmentId, Position: oldUser.Position, RoleCode: oldUser.RoleCode },
      afterData: { DepartmentId: data.departmentId, Position: data.position, RoleCode: data.roleCode },
    });

    res.json({
      message:
        emailChanged || phoneChanged
          ? 'Cập nhật tài khoản thành công. Email/SĐT mới cần xác minh lại.'
          : 'Cập nhật tài khoản thành công.',
    });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/users/:id/status
router.patch('/:id/status', async (req, res, next) => {
  try {
    const targetId = Number(req.params.id);
    if (targetId === req.user.userId) {
      return res.status(400).json({ message: 'Không thể tự vô hiệu hóa hoặc khóa chính tài khoản đang đăng nhập.' });
    }
    const { isActive, unlock } = req.body || {};
    const oldRes = await db.query(`SELECT Username, IsActive, LockedUntil FROM dbo.Users WHERE UserId = @id`, {
      id: targetId,
    });
    if (!oldRes.recordset[0]) return res.status(404).json({ message: 'Không tìm thấy tài khoản.' });

    if (unlock) {
      await db.query(
        `UPDATE dbo.Users SET FailedLoginAttempts = 0, LockedUntil = NULL, AccountStatus = CASE WHEN IsActive = 1 THEN 'ACTIVE' ELSE 'DISABLED' END, UpdatedAt = SYSDATETIME() WHERE UserId = @id`,
        { id: targetId }
      );
      await logAudit({
        req,
        action: 'UNLOCK_USER',
        entityType: 'USER',
        entityId: `#${targetId}`,
        details: `Mở khóa tài khoản ${oldRes.recordset[0].Username}`,
      });
      return res.json({ message: 'Đã mở khóa tài khoản.' });
    }

    const activeBit = isActive ? 1 : 0;
    await db.query(
      `UPDATE dbo.Users SET IsActive = @a, AccountStatus = @accStatus, UpdatedAt = SYSDATETIME() WHERE UserId = @id`,
      { a: activeBit, accStatus: activeBit ? 'ACTIVE' : 'DISABLED', id: targetId }
    );
    if (!activeBit) {
      await db.query(`UPDATE dbo.UserSessions SET IsRevoked = 1 WHERE UserId = @id`, { id: targetId });
    }

    await logAudit({
      req,
      action: activeBit ? 'ACTIVATE_USER' : 'DEACTIVATE_USER',
      entityType: 'USER',
      entityId: `#${targetId}`,
      details: `${activeBit ? 'Kích hoạt lại' : 'Vô hiệu hóa'} tài khoản ${oldRes.recordset[0].Username}`,
      severity: 'WARNING',
    });

    res.json({ message: activeBit ? 'Đã kích hoạt lại tài khoản.' : 'Đã vô hiệu hóa tài khoản và thu hồi mọi phiên đăng nhập.' });
  } catch (err) {
    next(err);
  }
});

/**
 * Cấp lại mật khẩu tạm ngẫu nhiên (bắt buộc đổi khi đăng nhập), thu hồi phiên cũ và gửi email thông báo.
 */
async function resetPasswordAndSendCredentials({ targetId, tempPass, req, auditAction, auditDetails, forceInitialTemplate = false }) {
  const uRes = await db.query(
    `SELECT UserId, StaffCode, Username, FullName, Email, AccountStatus FROM dbo.Users WHERE UserId = @id`,
    { id: targetId }
  );
  const targetUser = uRes.recordset[0];
  if (!targetUser) return null;

  const hash = await bcrypt.hash(tempPass, 10);
  await db.query(
    `UPDATE dbo.Users
     SET PasswordHash = @hash, MustChangePassword = 1, FailedLoginAttempts = 0, LockedUntil = NULL, AccountStatus = 'PENDING_ACTIVATION', UpdatedAt = SYSDATETIME()
     WHERE UserId = @id`,
    { hash, id: targetId }
  );
  await db.query(`UPDATE dbo.UserSessions SET IsRevoked = 1 WHERE UserId = @id`, { id: targetId });

  await logAudit({
    req,
    action: auditAction,
    entityType: 'USER',
    entityId: `#${targetId}`,
    details: auditDetails(targetUser),
    severity: 'WARNING',
  });

  const isReset = forceInitialTemplate ? targetUser.AccountStatus !== 'PENDING_ACTIVATION' : true;
  const emailDelivery = await sendAccountCredentialsEmail({
    user: targetUser,
    rawPassword: tempPass,
    isReset,
    sentByUserId: req.user.userId,
  });

  return { targetUser, emailDelivery };
}

// POST /api/users/:id/reset-password
router.post('/:id/reset-password', async (req, res, next) => {
  try {
    const targetId = Number(req.params.id);
    const tempPass = req.body?.newPassword ? String(req.body.newPassword) : generateSecureInitialPassword();
    if (tempPass.length < 8) {
      return res.status(400).json({ message: 'Mật khẩu đặt lại tối thiểu 8 ký tự.' });
    }

    const result = await resetPasswordAndSendCredentials({
      targetId,
      tempPass,
      req,
      auditAction: 'RESET_PASSWORD',
      auditDetails: (u) => `Đặt lại mật khẩu cho tài khoản ${u.Username} (bắt buộc đổi khi đăng nhập)`,
    });
    if (!result) return res.status(404).json({ message: 'Không tìm thấy tài khoản.' });

    res.json({
      message: 'Đã đặt lại mật khẩu, thu hồi phiên cũ và xử lý gửi email thông báo.',
      oneTimePassword: tempPass,
      emailDelivery: result.emailDelivery,
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/users/:id/resend-credentials
router.post('/:id/resend-credentials', async (req, res, next) => {
  try {
    const targetId = Number(req.params.id);
    const checkRes = await db.query(`SELECT UserId, Email FROM dbo.Users WHERE UserId = @id`, { id: targetId });
    const existing = checkRes.recordset[0];
    if (!existing) return res.status(404).json({ message: 'Không tìm thấy tài khoản.' });
    if (!existing.Email) return res.status(400).json({ message: 'Tài khoản này chưa có địa chỉ email.' });

    const tempPass = generateSecureInitialPassword();
    const result = await resetPasswordAndSendCredentials({
      targetId,
      tempPass,
      req,
      auditAction: 'SEND_ACCOUNT_EMAIL',
      auditDetails: (u) => `Cấp lại mật khẩu tạm và gửi email thông tin đăng nhập tới ${u.Email} cho ${u.Username}`,
      forceInitialTemplate: true,
    });

    res.json({
      message: result.emailDelivery?.sent
        ? `Đã gửi thông tin đăng nhập và mật khẩu tạm mới tới ${result.targetUser.Email}.`
        : 'Đã cấp mật khẩu tạm mới nhưng chưa gửi được email ra ngoài (kiểm tra cấu hình SMTP).',
      oneTimePassword: tempPass,
      emailDelivery: result.emailDelivery,
    });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/users/:id (Xóa vĩnh viễn tài khoản chưa phát sinh nghiệp vụ công văn)
router.delete('/:id', async (req, res, next) => {
  try {
    const targetId = Number(req.params.id);
    if (!Number.isInteger(targetId) || targetId <= 0) {
      return res.status(400).json({ message: 'ID tài khoản không hợp lệ.' });
    }
    if (targetId === req.user.userId) {
      return res.status(400).json({ message: 'Không thể tự xóa chính tài khoản đang đăng nhập.' });
    }

    const uRes = await db.query(
      `SELECT UserId, StaffCode, Username, FullName, RoleCode, IsActive FROM dbo.Users WHERE UserId = @id`,
      { id: targetId }
    );
    const targetUser = uRes.recordset[0];
    if (!targetUser) return res.status(404).json({ message: 'Không tìm thấy tài khoản.' });
    if (String(targetUser.Username || '').toLowerCase() === 'admin') {
      return res.status(400).json({ message: 'Không thể xóa tài khoản quản trị mặc định (admin).' });
    }

    if (targetUser.RoleCode === 'ADMIN' && targetUser.IsActive) {
      const adminCntRes = await db.query(
        `SELECT COUNT(*) AS Cnt FROM dbo.Users WHERE RoleCode = 'ADMIN' AND IsActive = 1 AND UserId <> @id`,
        { id: targetId }
      );
      if ((adminCntRes.recordset[0]?.Cnt || 0) === 0) {
        return res.status(400).json({ message: 'Hệ thống phải giữ ít nhất 1 Quản trị viên đang hoạt động.' });
      }
    }

    const refRes = await db.query(
      `SELECT
        (SELECT COUNT(*) FROM dbo.Documents WHERE CreatedBy = @id OR ApprovedBy = @id OR SignedBy = @id OR PublishedBy = @id OR DeletedBy = @id) +
        (SELECT COUNT(*) FROM dbo.DocumentSignatures WHERE SignerUserId = @id) +
        (SELECT COUNT(*) FROM dbo.DocumentApprovals WHERE ApproverUserId = @id) +
        (SELECT COUNT(*) FROM dbo.DocumentAttachments WHERE UploadedBy = @id) +
        (SELECT COUNT(*) FROM dbo.DocumentDispatches WHERE DispatchedBy = @id) +
        (SELECT COUNT(*) FROM dbo.DocumentVersions WHERE CreatedBy = @id) +
        (SELECT COUNT(*) FROM dbo.DocumentStatusHistory WHERE ChangedBy = @id) +
        (SELECT COUNT(*) FROM dbo.DocumentProcessing WHERE AssignedToUserId = @id OR AssignedByUserId = @id OR ApprovedBy = @id) +
        (SELECT COUNT(*) FROM dbo.DocumentProcessingHistory WHERE OldAssigneeId = @id OR NewAssigneeId = @id OR ChangedBy = @id) +
        (SELECT COUNT(*) FROM dbo.DocumentRecipients WHERE ConfirmedBy = @id) +
        (SELECT COUNT(*) FROM dbo.DocumentTemplates WHERE CreatedBy = @id) +
        (SELECT COUNT(*) FROM dbo.Delegations WHERE FromUserId = @id OR ToUserId = @id) AS LinkedCount`,
      { id: targetId }
    );
    const linkedCount = refRes.recordset[0]?.LinkedCount || 0;
    if (linkedCount > 0) {
      return res.status(409).json({
        message: `Không thể xóa vĩnh viễn "${targetUser.Username}" vì tài khoản đã phát sinh ${linkedCount} dữ liệu nghiệp vụ công văn/xử lý/ký duyệt. Vui lòng dùng chức năng Vô hiệu hóa để bảo toàn hồ sơ.`,
      });
    }

    await db.transaction(async (tx) => {
      await tx.query(`DELETE FROM dbo.UserSessions WHERE UserId = @id`, { id: targetId });
      await tx.query(`DELETE FROM dbo.UserRoles WHERE UserId = @id`, { id: targetId });
      await tx.query(`UPDATE dbo.UserRoles SET AssignedBy = NULL WHERE AssignedBy = @id`, { id: targetId });
      await tx.query(`DELETE FROM dbo.IdentityVerifications WHERE UserId = @id`, { id: targetId });
      await tx.query(`DELETE FROM dbo.Notifications WHERE UserId = @id`, { id: targetId });
      await tx.query(`DELETE FROM dbo.DepartmentHistory WHERE UserId = @id`, { id: targetId });
      await tx.query(`UPDATE dbo.DepartmentHistory SET ChangedBy = NULL WHERE ChangedBy = @id`, { id: targetId });
      await tx.query(`UPDATE dbo.EmailLogs SET UserId = NULL WHERE UserId = @id`, { id: targetId });
      await tx.query(`UPDATE dbo.EmailLogs SET SentBy = NULL WHERE SentBy = @id`, { id: targetId });
      await tx.query(`UPDATE dbo.SecurityEvents SET UserId = NULL WHERE UserId = @id`, { id: targetId });
      await tx.query(`UPDATE dbo.SystemConfigs SET UpdatedBy = NULL WHERE UpdatedBy = @id`, { id: targetId });
      await tx.query(`UPDATE dbo.BackupRecords SET CreatedBy = NULL WHERE CreatedBy = @id`, { id: targetId });
      await tx.query(`UPDATE dbo.Departments SET HeadUserId = NULL WHERE HeadUserId = @id`, { id: targetId });
      await tx.query(`DELETE FROM dbo.Users WHERE UserId = @id`, { id: targetId });
    });

    await logAudit({
      req,
      action: 'DELETE_USER',
      entityType: 'USER',
      entityId: `#${targetId}`,
      details: `Xóa vĩnh viễn tài khoản ${targetUser.Username} (${targetUser.StaffCode} - ${targetUser.FullName})`,
      severity: 'WARNING',
    });

    res.json({ message: `Đã xóa vĩnh viễn tài khoản ${targetUser.Username}.` });
  } catch (err) {
    next(err);
  }
});

// GET /api/users/:id/history
router.get('/:id/history', async (req, res, next) => {
  try {
    const r = await db.query(
      `SELECT h.*, od.Name AS OldDepartmentName, nd.Name AS NewDepartmentName, cb.FullName AS ChangedByName
       FROM dbo.DepartmentHistory h
       LEFT JOIN dbo.Departments od ON od.DepartmentId = h.OldDepartmentId
       LEFT JOIN dbo.Departments nd ON nd.DepartmentId = h.NewDepartmentId
       LEFT JOIN dbo.Users cb ON cb.UserId = h.ChangedBy
       WHERE h.UserId = @id
       ORDER BY h.ChangedAt DESC`,
      { id: Number(req.params.id) }
    );
    res.json({ history: r.recordset });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
