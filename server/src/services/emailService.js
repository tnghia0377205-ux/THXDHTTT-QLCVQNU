const fs = require('fs');
const path = require('path');
const nodemailer = require('nodemailer');
const db = require('../config/db');

const ENV_FILE_PATH = path.resolve(__dirname, '../../.env');
const SMTP_SYSTEM_KEYS = [
  { envKey: 'SMTP_HOST', configKey: 'SMTP.HOST', desc: 'Máy chủ SMTP gửi email tự động' },
  { envKey: 'SMTP_PORT', configKey: 'SMTP.PORT', desc: 'Cổng kết nối SMTP (587 STARTTLS hoặc 465 SSL)' },
  { envKey: 'SMTP_USER', configKey: 'SMTP.USER', desc: 'Tài khoản email dùng gửi thông báo' },
  { envKey: 'SMTP_FROM', configKey: 'SMTP.FROM', desc: 'Tên và địa chỉ người gửi hiển thị' },
];

function createSmtpTransporter(smtp) {
  return nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.secure,
    auth: { user: smtp.user, pass: smtp.pass },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
  });
}

function formatEnvValue(val) {
  const s = String(val ?? '').replace(/[\r\n]/g, '').trim();
  if (!s) return '';
  if (/[\s#"']/.test(s)) {
    return `"${s.replace(/"/g, '\\"')}"`;
  }
  return s;
}

/**
 * Đồng bộ cấu hình SMTP xuống server/.env để giữ trạng thái qua các lần khởi động lại
 * mà không lưu SMTP_PASS vào bảng SystemConfigs trong SQL Server.
 */
function syncSmtpToEnvFile(envPairs) {
  if (!fs.existsSync(ENV_FILE_PATH)) return;
  let content = fs.readFileSync(ENV_FILE_PATH, 'utf8');
  const eol = content.includes('\r\n') ? '\r\n' : '\n';

  for (const [key, rawVal] of Object.entries(envPairs)) {
    if (rawVal === undefined) continue;
    const line = `${key}=${formatEnvValue(rawVal)}`;
    const regex = new RegExp(`^${key}=.*$`, 'm');
    if (regex.test(content)) {
      content = content.replace(regex, line);
    } else {
      content = `${content.trimEnd()}${eol}${line}${eol}`;
    }
  }

  fs.writeFileSync(ENV_FILE_PATH, content, 'utf8');
}

async function getSmtpConfig() {
  const cfgRes = await db.query(
    `SELECT ConfigKey, ConfigValue FROM dbo.SystemConfigs WHERE ConfigKey IN ('SMTP.HOST', 'SMTP.PORT', 'SMTP.USER', 'SMTP.FROM')`
  );
  const dbCfg = Object.fromEntries((cfgRes.recordset || []).map((r) => [r.ConfigKey, r.ConfigValue]));

  const host = (process.env.SMTP_HOST || dbCfg['SMTP.HOST'] || '').trim();
  const port = Number(process.env.SMTP_PORT || dbCfg['SMTP.PORT'] || 587);
  const secure = String(process.env.SMTP_SECURE || (port === 465 ? 'true' : 'false')).toLowerCase() === 'true';
  const user = (process.env.SMTP_USER || dbCfg['SMTP.USER'] || '').trim();
  const pass = (process.env.SMTP_PASS || '').trim();
  const from = (process.env.SMTP_FROM || dbCfg['SMTP.FROM'] || 'Công văn số QNU <no-reply@qnu.edu.vn>').trim();

  return { host, port, secure, user, pass, from };
}

async function recordEmailLog({ userId = null, recipientEmail, subject, emailType, status, messageId = null, errorMessage = null, sentBy = null }) {
  try {
    await db.query(
      `INSERT INTO dbo.EmailLogs (UserId, RecipientEmail, Subject, EmailType, Status, MessageId, ErrorMessage, SentBy)
       VALUES (@uid, @to, @sub, @type, @st, @mid, @err, @by)`,
      {
        uid: userId,
        to: String(recipientEmail || '').slice(0, 145),
        sub: String(subject || '').slice(0, 245),
        type: emailType,
        st: status,
        mid: messageId ? String(messageId).slice(0, 195) : null,
        err: errorMessage ? String(errorMessage).slice(0, 490) : null,
        by: sentBy,
      }
    );
  } catch (err) {
    console.error('EmailLog insert error:', err.message);
  }
}

async function dispatchViaWebhook({ webhookUrl, from, to, subject, text, html }) {
  const res = await fetch(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    redirect: 'follow',
    body: JSON.stringify({
      secret: process.env.MAIL_WEBHOOK_SECRET || '',
      from,
      to,
      subject,
      text,
      html,
    }),
  });
  const bodyText = await res.text();
  let parsed = null;
  try {
    parsed = JSON.parse(bodyText);
  } catch {}
  if (!res.ok || (parsed && parsed.ok === false)) {
    throw new Error(parsed?.error || `HTTP ${res.status}: ${bodyText.slice(0, 160)}`);
  }
  return parsed?.messageId || `webhook-${Date.now()}`;
}

async function dispatchMail({ userId = null, to, subject, text, html, emailType, sentBy = null }) {
  const smtp = await getSmtpConfig();
  const webhookUrl = String(process.env.MAIL_WEBHOOK_URL || '').trim();

  if (webhookUrl) {
    try {
      const messageId = await dispatchViaWebhook({ webhookUrl, from: smtp.from, to, subject, text, html });
      await recordEmailLog({
        userId,
        recipientEmail: to,
        subject,
        emailType,
        status: 'SENT',
        messageId,
        sentBy,
      });
      return { sent: true, status: 'SENT', messageId, detail: `Đã gửi email tự động (HTTPS Relay) tới ${to}.` };
    } catch (err) {
      await recordEmailLog({
        userId,
        recipientEmail: to,
        subject,
        emailType,
        status: 'FAILED',
        errorMessage: err.message,
        sentBy,
      });
      return { sent: false, status: 'FAILED', detail: `Gửi email qua HTTPS Relay thất bại: ${err.message}` };
    }
  }

  if (!smtp.host || !smtp.user || !smtp.pass) {
    const missing = [!smtp.host && 'SMTP_HOST', !smtp.user && 'SMTP_USER', !smtp.pass && 'SMTP_PASS'].filter(Boolean).join(', ');
    const detail = `Chưa cấu hình đầy đủ ${missing} (tại mục Quản trị hệ thống -> Máy chủ Email SMTP hoặc server/.env) nên chưa gửi được email ra ngoài.`;
    await recordEmailLog({
      userId,
      recipientEmail: to,
      subject,
      emailType,
      status: 'SMTP_NOT_CONFIGURED',
      errorMessage: detail,
      sentBy,
    });
    return { sent: false, status: 'SMTP_NOT_CONFIGURED', detail };
  }

  try {
    const transporter = createSmtpTransporter(smtp);

    const info = await transporter.sendMail({
      from: smtp.from,
      to,
      subject,
      text,
      html,
    });

    await recordEmailLog({
      userId,
      recipientEmail: to,
      subject,
      emailType,
      status: 'SENT',
      messageId: info.messageId,
      sentBy,
    });
    return { sent: true, status: 'SENT', messageId: info.messageId, detail: `Đã gửi email tự động tới ${to}.` };
  } catch (err) {
    await recordEmailLog({
      userId,
      recipientEmail: to,
      subject,
      emailType,
      status: 'FAILED',
      errorMessage: err.message,
      sentBy,
    });
    return { sent: false, status: 'FAILED', detail: `Gửi email thất bại: ${err.message}` };
  }
}

async function sendAccountCredentialsEmail({ user, rawPassword, isReset = false, sentByUserId = null }) {
  const appUrl = process.env.APP_PUBLIC_URL || 'http://localhost:5173';
  const subject = isReset
    ? '[Công văn số QNU] Thông báo đặt lại mật khẩu tài khoản nội bộ'
    : '[Công văn số QNU] Thông tin cấp tài khoản hệ thống quản lý công văn';

  const text = [
    `Kính gửi Ông/Bà ${user.FullName} (${user.StaffCode}),`,
    '',
    isReset
      ? 'Quản trị viên hệ thống Công văn số QNU đã đặt lại mật khẩu tài khoản nội bộ của Ông/Bà.'
      : 'Phòng Hành chính - Tổng hợp và Quản trị hệ thống Trường Đại học Quy Nhơn thông báo tài khoản Công văn số QNU của Ông/Bà đã được khởi tạo.',
    '',
    `- Tên đăng nhập: ${user.Username}`,
    `- Mật khẩu tạm thời (sinh tự động): ${rawPassword}`,
    `- Địa chỉ truy cập: ${appUrl}`,
    '',
    'LƯU Ý BẢO MẬT QUAN TRỌNG:',
    'Theo quy định an toàn thông tin của Nhà trường, Ông/Bà BẮT BUỘC phải đổi mật khẩu ngay tại lần đăng nhập đầu tiên trước khi sử dụng các chức năng nghiệp vụ.',
    '',
    'Trân trọng,',
    'Hệ thống Công văn số QNU — Trường Đại học Quy Nhơn',
  ].join('\n');

  const html = `
    <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #0f172a; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
      <div style="background: #0f172a; color: #ffffff; padding: 18px 24px;">
        <h2 style="margin: 0; font-size: 17px;">Công văn số QNU — Trường Đại học Quy Nhơn</h2>
        <p style="margin: 4px 0 0; font-size: 12px; color: #cbd5e1;">Thông tin tài khoản truy cập hệ thống quản lý văn bản điện tử</p>
      </div>
      <div style="padding: 24px;">
        <p>Kính gửi Ông/Bà <strong>${user.FullName}</strong> (Mã cán bộ: <strong>${user.StaffCode}</strong>),</p>
        <p>${
          isReset
            ? 'Mật khẩu tài khoản nội bộ của Ông/Bà vừa được Quản trị viên đặt lại với thông tin truy cập như sau:'
            : 'Tài khoản truy cập hệ thống <strong>Công văn số QNU</strong> của Ông/Bà đã được cấp thành công:'
        }</p>
        <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; padding: 14px 18px; margin: 16px 0;">
          <div><strong>Tên đăng nhập:</strong> <code style="font-size: 14px; color: #1d4ed8;">${user.Username}</code></div>
          <div style="margin-top: 6px;"><strong>Mật khẩu tạm thời:</strong> <code style="font-size: 14px; color: #b91c1c;">${rawPassword}</code></div>
          <div style="margin-top: 6px;"><strong>Cổng đăng nhập:</strong> <a href="${appUrl}">${appUrl}</a></div>
        </div>
        <div style="background: #fffbeb; border: 1px solid #fde68a; border-radius: 8px; padding: 12px 14px; font-size: 13px; color: #92400e;">
          <strong>Lưu ý bắt buộc:</strong> Ông/Bà bắt buộc phải đổi mật khẩu ngay khi đăng nhập lần đầu tiên để kích hoạt đầy đủ các chức năng nghiệp vụ.
        </div>
      </div>
    </div>
  `;

  return dispatchMail({
    userId: user.UserId,
    to: user.Email,
    subject,
    text,
    html,
    emailType: isReset ? 'PASSWORD_RESET' : 'ACCOUNT_CREATED',
    sentBy: sentByUserId,
  });
}

async function sendPasswordRecoveryEmail({ user, code }) {
  const subject = '[Công văn số QNU] Mã xác thực khôi phục mật khẩu';
  const text = `Xin chào ${user.Username},\nMã xác thực khôi phục mật khẩu của bạn là: ${code} (có hiệu lực trong 10 phút).\nNếu bạn không yêu cầu khôi phục mật khẩu, vui lòng bỏ qua email này.`;
  const html = `<p>Xin chào <strong>${user.Username}</strong>,</p><p>Mã xác thực khôi phục mật khẩu của bạn là: <strong style="font-size: 18px; color: #1d4ed8;">${code}</strong> (hiệu lực 10 phút).</p>`;

  return dispatchMail({
    userId: user.UserId,
    to: user.Email,
    subject,
    text,
    html,
    emailType: 'PASSWORD_RECOVERY',
  });
}

async function sendTestSmtpEmail({ toEmail, sentByUserId }) {
  return dispatchMail({
    to: toEmail,
    subject: '[Công văn số QNU] Kiểm tra kết nối gửi Email tự động',
    text: 'Đây là email kiểm thử từ hệ thống Công văn số QNU - Trường Đại học Quy Nhơn.',
    html: '<p><strong>Công văn số QNU:</strong> Kết nối gửi email tự động SMTP hoạt động thành công.</p>',
    emailType: 'TEST_SMTP',
    sentBy: sentByUserId,
  });
}

/**
 * Trả về trạng thái cấu hình SMTP công khai (tuyệt đối không trả mật khẩu SMTP_PASS).
 */
async function getSmtpStatus() {
  const smtp = await getSmtpConfig();
  const hasWebhook = Boolean(String(process.env.MAIL_WEBHOOK_URL || '').trim());
  const missingFields = [
    !smtp.host && 'SMTP_HOST',
    !smtp.user && 'SMTP_USER',
    !smtp.pass && 'SMTP_PASS',
  ].filter(Boolean);

  return {
    configured: hasWebhook || missingFields.length === 0,
    transport: hasWebhook ? 'HTTPS_WEBHOOK' : 'SMTP',
    hasWebhook,
    hasPassword: Boolean(smtp.pass),
    missingFields: hasWebhook ? [] : missingFields,
    host: smtp.host,
    port: smtp.port,
    secure: smtp.secure,
    user: smtp.user,
    from: smtp.from,
  };
}

function normalizeSmtpPassword(rawPass, host) {
  const trimmed = String(rawPass || '').trim();
  if (!trimmed) return '';
  if (String(host || '').toLowerCase().includes('gmail') && /^[a-z0-9]{4}(\s+[a-z0-9]{4}){3}$/i.test(trimmed)) {
    return trimmed.replace(/\s+/g, '');
  }
  return trimmed;
}

/**
 * Cập nhật cấu hình SMTP ngay tại runtime (process.env), ghi server/.env,
 * đồng bộ các khóa không nhạy cảm vào SystemConfigs và kiểm tra kết nối SMTP.
 */
async function updateSmtpConfig({ host, port, secure, user, pass, from, updatedByUserId = null }) {
  const current = await getSmtpConfig();
  const nextHost = String(host ?? current.host).trim();
  const parsedPort = Number(port ?? current.port ?? 587);
  const nextPort = Number.isFinite(parsedPort) && parsedPort > 0 && parsedPort <= 65535 ? parsedPort : 587;
  const nextSecure = secure !== undefined ? Boolean(secure) : nextPort === 465;
  const nextUser = String(user ?? current.user).trim();
  const nextFrom = String(from ?? (nextUser ? `Công văn số QNU <${nextUser}>` : current.from)).trim();

  const hasNewPass = typeof pass === 'string' && pass.trim().length > 0;
  const nextPass = hasNewPass ? normalizeSmtpPassword(pass, nextHost) : current.pass;

  process.env.SMTP_HOST = nextHost;
  process.env.SMTP_PORT = String(nextPort);
  process.env.SMTP_SECURE = nextSecure ? 'true' : 'false';
  process.env.SMTP_USER = nextUser;
  process.env.SMTP_FROM = nextFrom;
  if (hasNewPass) {
    process.env.SMTP_PASS = nextPass;
  }

  const envUpdates = {
    SMTP_HOST: nextHost,
    SMTP_PORT: String(nextPort),
    SMTP_SECURE: nextSecure ? 'true' : 'false',
    SMTP_USER: nextUser,
    SMTP_FROM: nextFrom,
  };
  if (hasNewPass) {
    envUpdates.SMTP_PASS = nextPass;
  }
  syncSmtpToEnvFile(envUpdates);

  const envMap = {
    SMTP_HOST: nextHost,
    SMTP_PORT: String(nextPort),
    SMTP_USER: nextUser,
    SMTP_FROM: nextFrom,
  };
  for (const item of SMTP_SYSTEM_KEYS) {
    const existingCfg = await db.query(`SELECT ConfigKey FROM dbo.SystemConfigs WHERE ConfigKey = @k`, { k: item.configKey });
    if (existingCfg.recordset.length > 0) {
      await db.query(
        `UPDATE dbo.SystemConfigs SET ConfigValue = @v, UpdatedBy = @u, UpdatedAt = SYSDATETIME() WHERE ConfigKey = @k`,
        { k: item.configKey, v: envMap[item.envKey], u: updatedByUserId }
      );
    } else {
      await db.query(
        `INSERT INTO dbo.SystemConfigs (ConfigKey, ConfigValue, ConfigGroup, Description, UpdatedBy)
         VALUES (@k, @v, N'EMAIL', @d, @u)`,
        { k: item.configKey, v: envMap[item.envKey], d: item.desc, u: updatedByUserId }
      );
    }
  }

  const status = await getSmtpStatus();
  if (!status.configured) {
    return {
      saved: true,
      verified: false,
      status,
      detail: `Đã lưu thông tin máy chủ (${nextHost || 'chưa đặt host'}), nhưng còn thiếu: ${status.missingFields.join(', ')}.`,
    };
  }

  try {
    const transporter = createSmtpTransporter({
      host: nextHost,
      port: nextPort,
      secure: nextSecure,
      user: nextUser,
      pass: nextPass,
    });
    await transporter.verify();
    return {
      saved: true,
      verified: true,
      status,
      detail: 'Đã lưu cấu hình và xác thực kết nối máy chủ SMTP thành công.',
    };
  } catch (err) {
    return {
      saved: true,
      verified: false,
      status,
      detail: `Đã lưu cấu hình nhưng kiểm tra kết nối SMTP thất bại: ${err.message}`,
    };
  }
}

module.exports = {
  getSmtpStatus,
  updateSmtpConfig,
  sendAccountCredentialsEmail,
  sendPasswordRecoveryEmail,
  sendTestSmtpEmail,
};
