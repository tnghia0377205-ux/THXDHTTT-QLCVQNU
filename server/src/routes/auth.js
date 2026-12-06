const express = require('express');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const rateLimit = require('express-rate-limit');
const { v4: uuidv4 } = require('uuid');
const { z } = require('zod');

const db = require('../config/db');
const { authenticate } = require('../middleware/auth');
const { validateBody } = require('../middleware/validate');
const { logAudit, logSecurityEvent } = require('../services/auditService');
const { generateTotpSecret, buildOtpAuthUri, verifyTotp } = require('../services/totpService');
const { sendPasswordRecoveryEmail } = require('../services/emailService');

const router = express.Router();

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 25,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Quá nhiều yêu cầu đăng nhập. Vui lòng thử lại sau 15 phút.' },
});

const otpLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Quá nhiều yêu cầu xác thực OTP. Vui lòng thử lại sau.' },
});

const strongPasswordRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,64}$/;
const COMMON_WEAK_PASSWORDS = new Set([
  'password123!',
  'admin@123',
  'admin123456',
  '12345678',
  'qwerty@123',
  'qnu@2026',
  'admin@qnu2026',
]);

function isCompromisedOrCommon(pwd) {
  return COMMON_WEAK_PASSWORDS.has(String(pwd || '').trim().toLowerCase());
}

const loginSchema = z.object({
  username: z.string().trim().min(2, 'Vui lòng nhập tên đăng nhập hoặc mã cán bộ.'),
  password: z.string().min(1, 'Vui lòng nhập mật khẩu.'),
  mfaCode: z.string().trim().optional(),
});

function signTokens(user, sid) {
  const accessToken = jwt.sign(
    { userId: user.UserId, username: user.Username, roleCode: user.RoleCode, sid },
    process.env.JWT_ACCESS_SECRET,
    { expiresIn: process.env.JWT_ACCESS_EXPIRES || '15m' }
  );
  const refreshToken = jwt.sign(
    { userId: user.UserId, sid, jti: uuidv4() },
    process.env.JWT_REFRESH_SECRET,
    { expiresIn: `${Number(process.env.JWT_REFRESH_EXPIRES_DAYS || 7)}d` }
  );
  return { accessToken, refreshToken };
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function setRefreshCookie(res, refreshToken) {
  const days = Number(process.env.JWT_REFRESH_EXPIRES_DAYS || 7);
  res.cookie('qnu_refresh_token', refreshToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: days * 24 * 60 * 60 * 1000,
    path: '/api/auth',
  });
}

function parseCookies(cookieHeader = '') {
  const out = {};
  for (const part of String(cookieHeader).split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return out;
}

// POST /api/auth/login
router.post('/login', loginLimiter, validateBody(loginSchema), async (req, res, next) => {
  try {
    const { username, password, mfaCode } = req.validatedBody;
    const normalizedInput = username.toLowerCase();

    const userRes = await db.query(
      `SELECT u.*, d.Name AS DepartmentName, d.Code AS DepartmentCode
       FROM dbo.Users u
       LEFT JOIN dbo.Departments d ON d.DepartmentId = u.DepartmentId
       WHERE LOWER(u.Username) = @u OR LOWER(u.StaffCode) = @u`,
      { u: normalizedInput }
    );
    const user = userRes.recordset[0];

    if (!user) {
      await logAudit({
        req,
        action: 'LOGIN_FAILED',
        entityType: 'AUTH',
        entityId: username,
        details: `Đăng nhập thất bại: tài khoản "${username}" không tồn tại`,
        result: 'FAILED',
        severity: 'WARNING',
      });
      return res.status(401).json({ message: 'Tên đăng nhập hoặc mật khẩu không đúng.' });
    }

    if (!user.IsActive || user.AccountStatus === 'DISABLED') {
      await logAudit({
        req,
        user: { userId: user.UserId, username: user.Username, roleCode: user.RoleCode },
        action: 'LOGIN_BLOCKED',
        entityType: 'AUTH',
        entityId: `#${user.UserId}`,
        details: 'Tài khoản đã bị vô hiệu hóa',
        result: 'FAILED',
        severity: 'WARNING',
      });
      return res.status(403).json({ message: 'Tài khoản đã bị vô hiệu hóa. Vui lòng liên hệ Quản trị viên.' });
    }

    if (user.LockedUntil && new Date(user.LockedUntil) > new Date()) {
      return res.status(423).json({
        message: 'Tài khoản đang tạm khóa do nhập sai mật khẩu nhiều lần. Vui lòng thử lại sau hoặc liên hệ Quản trị viên.',
      });
    }

    const validPass = await bcrypt.compare(password, user.PasswordHash);
    if (!validPass) {
      const nextFails = (user.FailedLoginAttempts || 0) + 1;
      const shouldLock = nextFails >= 5;
      await db.query(
        `UPDATE dbo.Users
         SET FailedLoginAttempts = @fails,
             LockedUntil = CASE WHEN @lock = 1 THEN DATEADD(MINUTE, 15, SYSDATETIME()) ELSE LockedUntil END,
             AccountStatus = CASE WHEN @lock = 1 THEN 'LOCKED' ELSE AccountStatus END,
             UpdatedAt = SYSDATETIME()
         WHERE UserId = @userId`,
        { fails: nextFails, lock: shouldLock ? 1 : 0, userId: user.UserId }
      );
      if (shouldLock) {
        await logSecurityEvent({
          userId: user.UserId,
          eventType: 'BRUTE_FORCE_LOCKOUT',
          severity: 'HIGH',
          ipAddress: req.clientIp,
          details: `Tài khoản ${user.Username} bị khóa 15 phút sau ${nextFails} lần nhập sai mật khẩu.`,
        });
      }
      await logAudit({
        req,
        user: { userId: user.UserId, username: user.Username, roleCode: user.RoleCode },
        action: 'LOGIN_FAILED',
        entityType: 'AUTH',
        entityId: `#${user.UserId}`,
        details: `Sai mật khẩu (lần ${nextFails})`,
        result: 'FAILED',
        severity: shouldLock ? 'CRITICAL' : 'WARNING',
      });
      return res.status(401).json({
        message: shouldLock
          ? 'Tài khoản đã bị khóa tạm thời 15 phút do nhập sai mật khẩu quá 5 lần.'
          : 'Tên đăng nhập hoặc mật khẩu không đúng.',
      });
    }

    // Thực thi MFA TOTP (RFC 6238) thực tế nếu tài khoản đã bật MFA
    if (user.MfaEnabled) {
      if (!mfaCode) {
        return res.status(200).json({
          mfaRequired: true,
          message: 'Tài khoản đã bật xác thực đa yếu tố (TOTP). Vui lòng nhập mã 6 số từ ứng dụng xác thực.',
        });
      }
      if (!verifyTotp(user.TotpSecret, mfaCode)) {
        await logAudit({
          req,
          user: { userId: user.UserId, username: user.Username, roleCode: user.RoleCode },
          action: 'MFA_FAILED',
          entityType: 'AUTH',
          entityId: `#${user.UserId}`,
          details: 'Nhập sai mã xác thực TOTP MFA',
          result: 'FAILED',
          severity: 'WARNING',
        });
        return res.status(401).json({ message: 'Mã TOTP MFA không chính xác hoặc đã hết hạn.' });
      }
    }

    const sid = uuidv4();
    const { accessToken, refreshToken } = signTokens(user, sid);
    const refreshHash = hashToken(refreshToken);
    const expiresDays = Number(process.env.JWT_REFRESH_EXPIRES_DAYS || 7);

    await db.query(
      `INSERT INTO dbo.UserSessions (SessionId, UserId, RefreshTokenHash, DeviceInfo, IpAddress, ExpiresAt)
       VALUES (@sid, @userId, @hash, @device, @ip, DATEADD(DAY, @days, SYSDATETIME()))`,
      {
        sid,
        userId: user.UserId,
        hash: refreshHash,
        device: (req.headers['user-agent'] || 'Unknown Device').slice(0, 290),
        ip: req.clientIp,
        days: expiresDays,
      }
    );

    await db.query(
      `UPDATE dbo.Users
       SET FailedLoginAttempts = 0, LockedUntil = NULL, AccountStatus = 'ACTIVE', LastLoginAt = SYSDATETIME(), UpdatedAt = SYSDATETIME()
       WHERE UserId = @userId`,
      { userId: user.UserId }
    );

    await logAudit({
      req,
      user: { userId: user.UserId, username: user.Username, roleCode: user.RoleCode, sid },
      action: 'LOGIN_SUCCESS',
      entityType: 'AUTH',
      entityId: `#${user.UserId}`,
      details: `Đăng nhập thành công với vai trò [${user.RoleCode}]`,
      result: 'SUCCESS',
      severity: 'INFO',
    });

    setRefreshCookie(res, refreshToken);

    res.json({
      accessToken,
      refreshToken,
      user: {
        userId: user.UserId,
        staffCode: user.StaffCode,
        username: user.Username,
        fullName: user.FullName,
        email: user.Email,
        phone: user.Phone,
        position: user.Position,
        departmentId: user.DepartmentId,
        departmentName: user.DepartmentName,
        roleCode: user.RoleCode,
        mustChangePassword: Boolean(user.MustChangePassword),
        mfaEnabled: Boolean(user.MfaEnabled),
        emailVerified: Boolean(user.EmailVerified),
        phoneVerified: Boolean(user.PhoneVerified),
      },
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/refresh (Refresh Token Rotation + Cookie support)
router.post('/refresh', async (req, res) => {
  try {
    const cookies = parseCookies(req.headers.cookie);
    const refreshToken = req.body?.refreshToken || cookies.qnu_refresh_token;
    if (!refreshToken) return res.status(401).json({ message: 'Thiếu Refresh Token.' });

    const payload = jwt.verify(refreshToken, process.env.JWT_REFRESH_SECRET);
    const incomingHash = hashToken(refreshToken);

    const sessRes = await db.query(
      `SELECT s.*, u.Username, u.RoleCode, u.IsActive, u.AccountStatus
       FROM dbo.UserSessions s
       JOIN dbo.Users u ON u.UserId = s.UserId
       WHERE s.SessionId = @sid AND s.UserId = @userId`,
      { sid: payload.sid, userId: payload.userId }
    );
    const sess = sessRes.recordset[0];

    if (!sess || !sess.IsActive || sess.AccountStatus === 'DISABLED' || sess.IsRevoked || new Date(sess.ExpiresAt) < new Date()) {
      return res.status(401).json({ message: 'Phiên đăng nhập không hợp lệ hoặc đã thu hồi.' });
    }

    if (sess.RefreshTokenHash !== incomingHash) {
      await db.query(`UPDATE dbo.UserSessions SET IsRevoked = 1 WHERE SessionId = @sid`, { sid: payload.sid });
      await logSecurityEvent({
        userId: payload.userId,
        eventType: 'REFRESH_TOKEN_REUSE',
        severity: 'CRITICAL',
        ipAddress: req.clientIp,
        details: `Phát hiện tái sử dụng Refresh Token cho phiên ${payload.sid}. Đã thu hồi phiên.`,
      });
      return res.status(401).json({ message: 'Phát hiện bất thường phiên đăng nhập. Vui lòng đăng nhập lại.' });
    }

    const tokens = signTokens({ UserId: sess.UserId, Username: sess.Username, RoleCode: sess.RoleCode }, payload.sid);
    await db.query(
      `UPDATE dbo.UserSessions SET RefreshTokenHash = @newHash, LastUsedAt = SYSDATETIME() WHERE SessionId = @sid`,
      { newHash: hashToken(tokens.refreshToken), sid: payload.sid }
    );

    setRefreshCookie(res, tokens.refreshToken);
    res.json(tokens);
  } catch {
    return res.status(401).json({ message: 'Refresh Token hết hạn hoặc không hợp lệ.' });
  }
});

// POST /api/auth/logout
router.post('/logout', authenticate, async (req, res, next) => {
  try {
    if (req.user.sid) {
      await db.query(`UPDATE dbo.UserSessions SET IsRevoked = 1 WHERE SessionId = @sid`, { sid: req.user.sid });
    }
    res.clearCookie('qnu_refresh_token', { path: '/api/auth' });
    await logAudit({
      req,
      action: 'LOGOUT',
      entityType: 'AUTH',
      entityId: `#${req.user.userId}`,
      details: `Đăng xuất phiên ${req.user.sid || ''}`,
    });
    res.json({ message: 'Đã đăng xuất.' });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/logout-all
router.post('/logout-all', authenticate, async (req, res, next) => {
  try {
    await db.query(`UPDATE dbo.UserSessions SET IsRevoked = 1 WHERE UserId = @userId`, { userId: req.user.userId });
    res.clearCookie('qnu_refresh_token', { path: '/api/auth' });
    await logAudit({
      req,
      action: 'LOGOUT_ALL_DEVICES',
      entityType: 'AUTH',
      entityId: `#${req.user.userId}`,
      details: 'Đăng xuất và thu hồi toàn bộ thiết bị',
      severity: 'WARNING',
    });
    res.json({ message: 'Đã thu hồi toàn bộ phiên đăng nhập trên mọi thiết bị.' });
  } catch (err) {
    next(err);
  }
});

// GET /api/auth/me
router.get('/me', authenticate, async (req, res) => {
  res.json({ user: req.user });
});

// GET /api/auth/sessions
router.get('/sessions', authenticate, async (req, res, next) => {
  try {
    const r = await db.query(
      `SELECT SessionId, DeviceInfo, IpAddress, IsRevoked, ExpiresAt, CreatedAt, LastUsedAt
       FROM dbo.UserSessions WHERE UserId = @userId ORDER BY LastUsedAt DESC`,
      { userId: req.user.userId }
    );
    res.json({ sessions: r.recordset, currentSessionId: req.user.sid });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/auth/sessions/:sessionId
router.delete('/sessions/:sessionId', authenticate, async (req, res, next) => {
  try {
    await db.query(`UPDATE dbo.UserSessions SET IsRevoked = 1 WHERE SessionId = @sid AND UserId = @userId`, {
      sid: req.params.sessionId,
      userId: req.user.userId,
    });
    await logAudit({
      req,
      action: 'REVOKE_SESSION',
      entityType: 'SESSION',
      entityId: req.params.sessionId,
      details: `Thu hồi phiên đăng nhập ${req.params.sessionId}`,
    });
    res.json({ message: 'Đã thu hồi phiên đăng nhập.' });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/change-password
const changePassSchema = z.object({
  currentPassword: z.string().min(1, 'Vui lòng nhập mật khẩu hiện tại.'),
  newPassword: z
    .string()
    .regex(strongPasswordRegex, 'Mật khẩu mới phải từ 8 ký tự, gồm chữ hoa, chữ thường, chữ số và ký tự đặc biệt.'),
});

router.post('/change-password', authenticate, validateBody(changePassSchema), async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.validatedBody;
    if (isCompromisedOrCommon(newPassword)) {
      return res.status(400).json({ message: 'Mật khẩu mới quá phổ biến hoặc nằm trong danh sách mật khẩu yếu. Vui lòng chọn mật khẩu mạnh hơn.' });
    }
    const uRes = await db.query(`SELECT PasswordHash FROM dbo.Users WHERE UserId = @userId`, {
      userId: req.user.userId,
    });
    const ok = await bcrypt.compare(currentPassword, uRes.recordset[0].PasswordHash);
    if (!ok) {
      return res.status(400).json({ message: 'Mật khẩu hiện tại không đúng.' });
    }
    if (currentPassword === newPassword) {
      return res.status(400).json({ message: 'Mật khẩu mới không được trùng mật khẩu hiện tại.' });
    }

    const newHash = await bcrypt.hash(newPassword, 10);
    await db.query(
      `UPDATE dbo.Users
       SET PasswordHash = @hash, MustChangePassword = 0, PasswordChangedAt = SYSDATETIME(), UpdatedAt = SYSDATETIME()
       WHERE UserId = @userId`,
      { hash: newHash, userId: req.user.userId }
    );

    await logAudit({
      req,
      action: 'CHANGE_PASSWORD',
      entityType: 'USER',
      entityId: `#${req.user.userId}`,
      details: 'Đổi mật khẩu tài khoản thành công',
    });

    res.json({ message: 'Đổi mật khẩu thành công.' });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/forgot-password & /reset-password-token (Khôi phục mật khẩu nội bộ)
router.post('/forgot-password', otpLimiter, async (req, res, next) => {
  try {
    const identifier = String(req.body?.identifier || '').trim().toLowerCase();
    if (!identifier) return res.status(400).json({ message: 'Vui lòng nhập tên đăng nhập, mã cán bộ hoặc email.' });

    const uRes = await db.query(
      `SELECT TOP 1 UserId, Username, Email, IsActive, AccountStatus
       FROM dbo.Users
       WHERE LOWER(Username) = @id OR LOWER(StaffCode) = @id OR LOWER(Email) = @id`,
      { id: identifier }
    );
    const user = uRes.recordset[0];
    if (user && user.IsActive && user.AccountStatus !== 'DISABLED') {
      const code = String(crypto.randomInt(100000, 1000000));
      const codeHash = await bcrypt.hash(code, 8);
      await db.query(
        `INSERT INTO dbo.IdentityVerifications (UserId, Channel, Target, CodeHash, ExpiresAt)
         VALUES (@uid, 'RECOVERY', @target, @hash, DATEADD(MINUTE, 10, SYSDATETIME()))`,
        { uid: user.UserId, target: user.Email, hash: codeHash }
      );
      await logAudit({
        req,
        user: { userId: user.UserId, username: user.Username, roleCode: 'SYSTEM' },
        action: 'REQUEST_PASSWORD_RECOVERY',
        entityType: 'USER',
        entityId: `#${user.UserId}`,
        details: `Yêu cầu mã khôi phục mật khẩu gửi tới ${user.Email}`,
      });
      await sendPasswordRecoveryEmail({ user, code });
      if (process.env.NODE_ENV !== 'production' && !process.env.SMTP_HOST) {
        console.log(`[QNU-MAIL-ADAPTER] Recovery code for ${user.Email}: ${code}`);
      }
    }

    res.json({
      message: 'Nếu thông tin định danh hợp lệ, mã khôi phục 6 số (hiệu lực 10 phút) đã được gửi qua kênh liên hệ đã đăng ký.',
    });
  } catch (err) {
    next(err);
  }
});

router.post('/reset-password-token', otpLimiter, async (req, res, next) => {
  try {
    const identifier = String(req.body?.identifier || '').trim().toLowerCase();
    const token = String(req.body?.token || '').trim();
    const newPassword = String(req.body?.newPassword || '');

    if (!strongPasswordRegex.test(newPassword) || isCompromisedOrCommon(newPassword)) {
      return res.status(400).json({ message: 'Mật khẩu mới không đạt chính sách bảo mật.' });
    }

    const uRes = await db.query(
      `SELECT TOP 1 UserId, Username, RoleCode FROM dbo.Users
       WHERE LOWER(Username) = @id OR LOWER(StaffCode) = @id OR LOWER(Email) = @id`,
      { id: identifier }
    );
    const user = uRes.recordset[0];
    if (!user) return res.status(400).json({ message: 'Thông tin khôi phục hoặc mã xác thực không hợp lệ.' });

    const verRes = await db.query(
      `SELECT TOP 1 * FROM dbo.IdentityVerifications
       WHERE UserId = @uid AND Channel = 'RECOVERY' AND VerifiedAt IS NULL AND ExpiresAt > SYSDATETIME()
       ORDER BY CreatedAt DESC`,
      { uid: user.UserId }
    );
    const rec = verRes.recordset[0];
    if (!rec || !(await bcrypt.compare(token, rec.CodeHash))) {
      return res.status(400).json({ message: 'Mã khôi phục không đúng hoặc đã hết hạn.' });
    }

    const newHash = await bcrypt.hash(newPassword, 10);
    await db.transaction(async (tx) => {
      await tx.query(`UPDATE dbo.IdentityVerifications SET VerifiedAt = SYSDATETIME() WHERE VerificationId = @id`, {
        id: rec.VerificationId,
      });
      await tx.query(
        `UPDATE dbo.Users SET PasswordHash = @hash, MustChangePassword = 0, FailedLoginAttempts = 0, LockedUntil = NULL, PasswordChangedAt = SYSDATETIME(), UpdatedAt = SYSDATETIME() WHERE UserId = @uid`,
        { hash: newHash, uid: user.UserId }
      );
      await tx.query(`UPDATE dbo.UserSessions SET IsRevoked = 1 WHERE UserId = @uid`, { uid: user.UserId });
    });

    await logAudit({
      req,
      user: { userId: user.UserId, username: user.Username, roleCode: user.RoleCode },
      action: 'RECOVER_PASSWORD_SUCCESS',
      entityType: 'USER',
      entityId: `#${user.UserId}`,
      details: 'Khôi phục mật khẩu bằng mã xác thực thành công và thu hồi các phiên cũ',
      severity: 'WARNING',
    });

    res.json({ message: 'Khôi phục mật khẩu thành công. Bạn có thể đăng nhập bằng mật khẩu mới.' });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/request-verification (Email / SĐT OTP — không lộ OTP qua API)
router.post('/request-verification', authenticate, otpLimiter, async (req, res, next) => {
  try {
    const channel = req.body?.channel === 'PHONE' ? 'PHONE' : 'EMAIL';
    const target = channel === 'EMAIL' ? req.user.email : req.user.phone;
    const code = String(crypto.randomInt(100000, 1000000));
    const codeHash = await bcrypt.hash(code, 8);

    await db.query(
      `INSERT INTO dbo.IdentityVerifications (UserId, Channel, Target, CodeHash, ExpiresAt)
       VALUES (@userId, @channel, @target, @codeHash, DATEADD(MINUTE, 10, SYSDATETIME()))`,
      { userId: req.user.userId, channel, target, codeHash }
    );

    if (process.env.NODE_ENV !== 'production') {
      console.log(`[QNU-${channel}-OTP] Verification code for ${target}: ${code}`);
    }

    await logAudit({
      req,
      action: 'REQUEST_VERIFICATION',
      entityType: 'USER',
      entityId: `#${req.user.userId}`,
      details: `Gửi yêu cầu mã xác minh ${channel} tới ${target}`,
    });

    res.json({
      message: `Đã gửi mã xác thực 6 số tới ${channel === 'EMAIL' ? 'Email' : 'Số điện thoại'} ${target} (hiệu lực 10 phút).`,
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/verify-identity
router.post('/verify-identity', authenticate, otpLimiter, async (req, res, next) => {
  try {
    const channel = req.body?.channel === 'PHONE' ? 'PHONE' : 'EMAIL';
    const code = String(req.body?.code || '').trim();
    if (!/^\d{6}$/.test(code)) return res.status(400).json({ message: 'Mã xác thực gồm 6 chữ số.' });

    const verRes = await db.query(
      `SELECT TOP 1 * FROM dbo.IdentityVerifications
       WHERE UserId = @userId AND Channel = @channel AND VerifiedAt IS NULL AND ExpiresAt > SYSDATETIME()
       ORDER BY CreatedAt DESC`,
      { userId: req.user.userId, channel }
    );
    const rec = verRes.recordset[0];
    if (!rec || !(await bcrypt.compare(code, rec.CodeHash))) {
      return res.status(400).json({ message: 'Mã xác thực không chính xác hoặc đã hết hạn.' });
    }

    await db.query(`UPDATE dbo.IdentityVerifications SET VerifiedAt = SYSDATETIME() WHERE VerificationId = @id`, {
      id: rec.VerificationId,
    });
    if (channel === 'EMAIL') {
      await db.query(`UPDATE dbo.Users SET EmailVerified = 1, UpdatedAt = SYSDATETIME() WHERE UserId = @userId`, {
        userId: req.user.userId,
      });
    } else {
      await db.query(`UPDATE dbo.Users SET PhoneVerified = 1, UpdatedAt = SYSDATETIME() WHERE UserId = @userId`, {
        userId: req.user.userId,
      });
    }

    await logAudit({
      req,
      action: 'VERIFY_IDENTITY',
      entityType: 'USER',
      entityId: `#${req.user.userId}`,
      details: `Xác minh thành công ${channel}`,
    });

    res.json({ message: `Xác minh ${channel === 'EMAIL' ? 'Email' : 'Số điện thoại'} thành công.` });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/mfa/setup (Tạo secret TOTP thực tế RFC 6238 để quét Authenticator)
router.post('/mfa/setup', authenticate, async (req, res, next) => {
  try {
    const secret = generateTotpSecret();
    const otpauthUri = buildOtpAuthUri({ secret, username: req.user.username });
    await db.query(`UPDATE dbo.Users SET TotpSecret = @secret WHERE UserId = @uid`, {
      secret,
      uid: req.user.userId,
    });
    res.json({ secret, otpauthUri });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/mfa/confirm (Xác nhận mã TOTP từ ứng dụng trước khi kích hoạt)
router.post('/mfa/confirm', authenticate, async (req, res, next) => {
  try {
    const { totpCode, currentPassword } = req.body || {};
    const uRes = await db.query(`SELECT PasswordHash, TotpSecret FROM dbo.Users WHERE UserId = @uid`, {
      uid: req.user.userId,
    });
    const u = uRes.recordset[0];
    if (!currentPassword || !(await bcrypt.compare(currentPassword, u.PasswordHash))) {
      return res.status(400).json({ message: 'Mật khẩu hiện tại không đúng.' });
    }
    if (!verifyTotp(u.TotpSecret, totpCode)) {
      return res.status(400).json({ message: 'Mã TOTP 6 số không khớp. Vui lòng đồng bộ lại ứng dụng Authenticator.' });
    }
    await db.query(`UPDATE dbo.Users SET MfaEnabled = 1, UpdatedAt = SYSDATETIME() WHERE UserId = @uid`, {
      uid: req.user.userId,
    });
    await logAudit({
      req,
      action: 'ENABLE_MFA_TOTP',
      entityType: 'USER',
      entityId: `#${req.user.userId}`,
      details: 'Kích hoạt xác thực đa yếu tố TOTP (RFC 6238)',
      severity: 'WARNING',
    });
    res.json({ message: 'Đã kích hoạt bảo vệ MFA TOTP thành công.', mfaEnabled: true });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/mfa/disable
router.post('/mfa/disable', authenticate, async (req, res, next) => {
  try {
    const { currentPassword } = req.body || {};
    const uRes = await db.query(`SELECT PasswordHash FROM dbo.Users WHERE UserId = @uid`, { uid: req.user.userId });
    if (!currentPassword || !(await bcrypt.compare(currentPassword, uRes.recordset[0].PasswordHash))) {
      return res.status(400).json({ message: 'Cần xác nhận mật khẩu hiện tại để tắt MFA.' });
    }
    await db.query(`UPDATE dbo.Users SET MfaEnabled = 0, TotpSecret = NULL, UpdatedAt = SYSDATETIME() WHERE UserId = @uid`, {
      uid: req.user.userId,
    });
    await logAudit({
      req,
      action: 'DISABLE_MFA_TOTP',
      entityType: 'USER',
      entityId: `#${req.user.userId}`,
      details: 'Tắt xác thực đa yếu tố TOTP',
      severity: 'WARNING',
    });
    res.json({ message: 'Đã tắt MFA TOTP.', mfaEnabled: false });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
