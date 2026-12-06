import React, { useEffect, useState } from 'react';
import { Database, HardDrive, Activity, Settings, ShieldCheck, Save, RefreshCw, Mail, Send, CheckCircle2, AlertTriangle, Sparkles } from 'lucide-react';
import { apiFetch } from '../api/client';
import { useAuth } from '../context/AuthContext';

const GROUP_LABELS = {
  CATALOG: 'Danh mục',
  SECURITY: 'Bảo mật',
  STORAGE: 'Lưu trữ',
  EMAIL: 'Thư điện tử',
};

const CONFIG_TITLE_MAP = {
  'CATALOG.CONFIDENTIALITY': 'Danh mục độ mật văn bản',
  'CATALOG.URGENCY': 'Danh mục độ khẩn văn bản',
  'SECURITY.LOCKOUT_MINUTES': 'Thời gian khóa tạm thời khi đăng nhập sai (phút)',
  'SECURITY.MAX_FAILED_LOGINS': 'Số lần đăng nhập sai tối đa trước khi khóa',
  'SECURITY.REQUIRE_MFA_HIGH_ROLES': 'Bắt buộc xác thực hai lớp cho Quản trị viên và Lãnh đạo',
  'UPLOAD.MAX_FILE_MB': 'Dung lượng tệp đính kèm tối đa (MB)',
  'SMTP.HOST': 'Máy chủ gửi thư (SMTP Host)',
  'SMTP.PORT': 'Cổng kết nối SMTP',
  'SMTP.USER': 'Tài khoản gửi thư (SMTP User)',
  'SMTP.FROM': 'Tên và địa chỉ người gửi mặc định',
};

const BACKUP_STATUS_LABELS = {
  COMPLETED: 'Đã hoàn tất',
  VERIFIED: 'Đã kiểm chứng phục hồi',
  FAILED: 'Thất bại',
};

export default function AdminSystemPage() {
  const { user } = useAuth();
  const [health, setHealth] = useState(null);
  const [configs, setConfigs] = useState([]);
  const [backups, setBackups] = useState([]);
  const [emailLogs, setEmailLogs] = useState([]);
  const [testEmail, setTestEmail] = useState('');
  const [smtpStatus, setSmtpStatus] = useState(null);
  const [smtpForm, setSmtpForm] = useState({
    host: '',
    port: '587',
    secure: false,
    user: '',
    pass: '',
    from: 'Công văn số QNU <no-reply@qnu.edu.vn>',
  });
  const [smtpBusy, setSmtpBusy] = useState(false);
  const [editMap, setEditMap] = useState({});
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  if (user?.roleCode !== 'ADMIN') {
    return (
      <div className="p-8 bg-white rounded-xl border border-rose-200 text-sm text-rose-700">
        Chỉ Quản trị viên mới được phép truy cập khu vực quản trị hệ thống.
      </div>
    );
  }

  async function load() {
    try {
      const [h, c, b, e, s] = await Promise.all([
        apiFetch('/admin/system-health'),
        apiFetch('/admin/configs'),
        apiFetch('/admin/backups'),
        apiFetch('/admin/email-logs'),
        apiFetch('/admin/smtp-config'),
      ]);
      setHealth(h);
      setConfigs(c.configs || []);
      setBackups(b.backups || []);
      setEmailLogs(e.emailLogs || []);
      if (s?.smtp) {
        setSmtpStatus(s.smtp);
        setSmtpForm((prev) => ({
          host: s.smtp.host || '',
          port: String(s.smtp.port || 587),
          secure: Boolean(s.smtp.secure),
          user: s.smtp.user || '',
          pass: prev.pass || '',
          from: s.smtp.from || 'Công văn số QNU <no-reply@qnu.edu.vn>',
        }));
      }
      const map = {};
      (c.configs || []).forEach((item) => {
        map[item.ConfigKey] = item.ConfigValue;
      });
      setEditMap(map);
    } catch (ex) {
      setErr(ex.message);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function saveConfig(key) {
    setErr('');
    setMsg('');
    try {
      const res = await apiFetch(`/admin/configs/${encodeURIComponent(key)}`, {
        method: 'PUT',
        body: JSON.stringify({ configValue: editMap[key] }),
      });
      setMsg(res.message);
      load();
    } catch (ex) {
      setErr(ex.message);
    }
  }

  async function createBackup() {
    setErr('');
    setMsg('');
    setBusy(true);
    try {
      const res = await apiFetch('/admin/backups', { method: 'POST' });
      setMsg(res.message);
      load();
    } catch (ex) {
      setErr(ex.message);
    } finally {
      setBusy(false);
    }
  }

  async function verifyBackup(id) {
    setErr('');
    setMsg('');
    try {
      const res = await apiFetch(`/admin/backups/${id}/verify`, { method: 'POST' });
      setMsg(res.message);
      load();
    } catch (ex) {
      setErr(ex.message);
    }
  }

  function applyGmailPreset() {
    setSmtpForm((prev) => ({
      ...prev,
      host: 'smtp.gmail.com',
      port: '587',
      secure: false,
      from: prev.user ? `Công văn số QNU <${prev.user}>` : prev.from,
    }));
  }

  async function handleSaveSmtp(e) {
    e.preventDefault();
    setErr('');
    setMsg('');
    setSmtpBusy(true);
    try {
      const res = await apiFetch('/admin/smtp-config', {
        method: 'PUT',
        body: JSON.stringify({
          host: smtpForm.host,
          port: Number(smtpForm.port || 587),
          secure: Boolean(smtpForm.secure),
          user: smtpForm.user,
          pass: smtpForm.pass,
          from: smtpForm.from,
        }),
      });
      if (res.status) setSmtpStatus(res.status);
      setSmtpForm((prev) => ({ ...prev, pass: '' }));
      if (res.verified) {
        setMsg(res.detail);
      } else {
        setErr(res.detail);
      }
      load();
    } catch (ex) {
      setErr(ex.message);
    } finally {
      setSmtpBusy(false);
    }
  }

  async function handleTestEmail(e) {
    e.preventDefault();
    setErr('');
    setMsg('');
    try {
      const res = await apiFetch('/admin/test-email', {
        method: 'POST',
        body: JSON.stringify({ toEmail: testEmail || user.email }),
      });
      setMsg(res.detail);
      load();
    } catch (ex) {
      setErr(ex.message);
      load();
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Quản trị Hệ thống, Sao lưu và Cấu hình</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Giám sát cơ sở dữ liệu, dung lượng lưu trữ tệp, cấu hình chính sách bảo mật và sao lưu phục hồi dữ liệu
          </p>
        </div>
        <button
          onClick={load}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-slate-200 bg-white hover:bg-slate-50"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Làm mới
        </button>
      </div>

      {err && <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700">{err}</div>}
      {msg && <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-700">{msg}</div>}

      {health && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white p-5 rounded-xl border border-slate-200/80 shadow-xs">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
              <span>CƠ SỞ DỮ LIỆU</span>
              <Database className="w-4 h-4 text-blue-600" />
            </div>
            <div className="text-xl font-bold text-emerald-700 mt-2">{health.dbName}</div>
            <div className="text-xs text-slate-500 mt-1">Độ trễ phản hồi: {health.dbLatencyMs} ms</div>
          </div>
          <div className="bg-white p-5 rounded-xl border border-slate-200/80 shadow-xs">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
              <span>HIỆU NĂNG MÁY CHỦ</span>
              <Activity className="w-4 h-4 text-indigo-600" />
            </div>
            <div className="text-xl font-bold text-slate-900 mt-2">Bộ nhớ: {health.memoryMb} MB</div>
            <div className="text-xs text-slate-500 mt-1">
              Hoạt động: {health.uptimeSeconds} giây · {health.metrics?.ActiveSessions} phiên
            </div>
          </div>
          <div className="bg-white p-5 rounded-xl border border-slate-200/80 shadow-xs">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
              <span>KHO TỆP RIÊNG TƯ</span>
              <HardDrive className="w-4 h-4 text-amber-600" />
            </div>
            <div className="text-xl font-bold text-slate-900 mt-2">
              {((health.storageDiskBytes || 0) / 1024 / 1024).toFixed(2)} MB
            </div>
            <div className="text-xs text-slate-500 mt-1">{health.storageFileCount} tệp đang lưu trữ</div>
          </div>
          <div className="bg-white p-5 rounded-xl border border-slate-200/80 shadow-xs">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
              <span>GIÁM SÁT AN TOÀN</span>
              <ShieldCheck className="w-4 h-4 text-rose-600" />
            </div>
            <div className="text-xl font-bold text-slate-900 mt-2">{health.metrics?.TotalAuditLogs ?? 0} bản ghi nhật ký</div>
            <div className="text-xs text-slate-500 mt-1">
              {health.metrics?.UnresolvedSecurityEvents ?? 0} cảnh báo chưa xử lý
            </div>
          </div>
        </div>
      )}

      <div className="bg-white rounded-xl border border-slate-200/80 shadow-xs overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-bold text-slate-900">Sao lưu và kiểm thử phục hồi dữ liệu</h2>
            <p className="text-xs text-slate-500">
              Tạo bản sao lưu toàn bộ cơ sở dữ liệu và kiểm chứng khả năng phục hồi an toàn
            </p>
          </div>
          <button
            onClick={createBackup}
            disabled={busy}
            className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {busy ? 'Đang sao lưu...' : 'Tạo bản sao lưu ngay'}
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="py-3 px-4">Thời gian</th>
                <th className="py-3 px-4">Đường dẫn tệp sao lưu</th>
                <th className="py-3 px-4">Dung lượng</th>
                <th className="py-3 px-4">Trạng thái</th>
                <th className="py-3 px-4 text-right">Kiểm thử phục hồi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {backups.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-slate-500">
                    Chưa có bản sao lưu nào được tạo từ bảng điều khiển.
                  </td>
                </tr>
              ) : (
                backups.map((b) => (
                  <tr key={b.BackupId}>
                    <td className="py-3 px-4 whitespace-nowrap">{new Date(b.CreatedAt).toLocaleString('vi-VN')}</td>
                    <td className="py-3 px-4 font-mono text-[11px] truncate max-w-sm">{b.FilePath}</td>
                    <td className="py-3 px-4">{((b.SizeBytes || 0) / 1024 / 1024).toFixed(2)} MB</td>
                    <td className="py-3 px-4">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                          b.Status === 'VERIFIED' ? 'bg-emerald-50 text-emerald-700' : 'bg-blue-50 text-blue-700'
                        }`}
                      >
                        {BACKUP_STATUS_LABELS[b.Status] || b.Status}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        onClick={() => verifyBackup(b.BackupId)}
                        className="px-2.5 py-1 rounded border border-slate-200 hover:bg-slate-50 font-medium"
                      >
                        Kiểm thử phục hồi
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200/80 shadow-xs overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center gap-2">
          <Settings className="w-4 h-4 text-slate-600" />
          <h2 className="text-sm font-bold text-slate-900">Cấu hình bảo mật và danh mục nghiệp vụ dùng chung</h2>
        </div>
        <div className="divide-y divide-slate-100">
          {configs.map((c) => (
            <div key={c.ConfigKey} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-bold text-slate-900 flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                    {GROUP_LABELS[c.ConfigGroup] || c.ConfigGroup}
                  </span>
                  <span>{CONFIG_TITLE_MAP[c.ConfigKey] || c.ConfigKey}</span>
                </div>
                <div className="text-xs text-slate-500 mt-1">{c.Description}</div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <input
                  type="text"
                  value={editMap[c.ConfigKey] ?? ''}
                  onChange={(e) => setEditMap((m) => ({ ...m, [c.ConfigKey]: e.target.value }))}
                  className="w-64 px-3 py-1.5 text-xs border border-slate-200 rounded-lg"
                />
                <button
                  onClick={() => saveConfig(c.ConfigKey)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-900 text-white hover:bg-slate-800"
                >
                  <Save className="w-3.5 h-3.5" /> Lưu
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* SMTP Configuration Card */}
      <div className="bg-white rounded-xl border border-slate-200/80 shadow-xs overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Mail className="w-4 h-4 text-blue-600 shrink-0" />
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-bold text-slate-900">Cấu hình Máy chủ Gửi Email (SMTP / Gmail)</h2>
                {smtpStatus?.configured ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                    <CheckCircle2 className="w-3 h-3" /> Đã sẵn sàng gửi mail
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                    <AlertTriangle className="w-3 h-3" />
                    Thiếu: {smtpStatus?.missingFields?.join(', ') || 'SMTP_HOST, SMTP_USER, SMTP_PASS'}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Cấu hình trực tiếp tại đây sẽ áp dụng ngay lập tức và tự động lưu vào <code>server/.env</code> (Mật khẩu SMTP không lưu dưới dạng văn bản thường trong CSDL).
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={applyGmailPreset}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 shrink-0"
          >
            <Sparkles className="w-3.5 h-3.5" /> Điền nhanh cấu hình Gmail
          </button>
        </div>

        <form onSubmit={handleSaveSmtp} className="p-5 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Máy chủ SMTP (SMTP_HOST)</label>
              <input
                type="text"
                required
                value={smtpForm.host}
                onChange={(e) => setSmtpForm((prev) => ({ ...prev, host: e.target.value }))}
                placeholder="smtp.gmail.com"
                className="w-full px-3 py-2 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Cổng SMTP (SMTP_PORT)</label>
              <input
                type="number"
                required
                min={1}
                max={65535}
                value={smtpForm.port}
                onChange={(e) => {
                  const val = e.target.value;
                  setSmtpForm((prev) => ({
                    ...prev,
                    port: val,
                    secure: Number(val) === 465,
                  }));
                }}
                placeholder="587"
                className="w-full px-3 py-2 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              />
            </div>
            <div className="flex items-end pb-2">
              <label className="inline-flex items-center gap-2 text-slate-700 font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={smtpForm.secure}
                  onChange={(e) => setSmtpForm((prev) => ({ ...prev, secure: e.target.checked }))}
                  className="rounded border-slate-300 text-blue-600"
                />
                Dùng SSL trực tiếp (Bật cho cổng 465, tắt cho 587 STARTTLS)
              </label>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Tài khoản Email gửi đi (SMTP_USER)</label>
              <input
                type="email"
                required
                value={smtpForm.user}
                onChange={(e) => setSmtpForm((prev) => ({ ...prev, user: e.target.value }))}
                placeholder="congvan.qnu@gmail.com"
                className="w-full px-3 py-2 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Mật khẩu ứng dụng (SMTP_PASS)</label>
              <input
                type="password"
                value={smtpForm.pass}
                onChange={(e) => setSmtpForm((prev) => ({ ...prev, pass: e.target.value }))}
                placeholder={
                  smtpStatus?.hasPassword
                    ? '•••••••••••• (Đã cấu hình — bỏ trống nếu giữ nguyên)'
                    : 'Nhập 16 ký tự Google App Password'
                }
                className="w-full px-3 py-2 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Hiển thị người gửi (SMTP_FROM)</label>
              <input
                type="text"
                value={smtpForm.from}
                onChange={(e) => setSmtpForm((prev) => ({ ...prev, from: e.target.value }))}
                placeholder="Công văn số QNU <email@gmail.com>"
                className="w-full px-3 py-2 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              />
            </div>
          </div>

          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200/80 text-xs text-slate-600 space-y-1">
            <div className="font-semibold text-slate-800">Hướng dẫn nhanh lấy Mật khẩu ứng dụng Gmail (Google App Password):</div>
            <div>1. Bật <strong>Xác minh 2 bước (2-Step Verification)</strong> trong Bảo mật tài khoản Google dùng để gửi mail.</div>
            <div>2. Truy cập <code>myaccount.google.com/apppasswords</code> → tạo mã mới (16 ký tự).</div>
            <div>3. Bấm <strong>Điền nhanh cấu hình Gmail</strong>, nhập Email + mã 16 ký tự vào ô <strong>Mật khẩu ứng dụng</strong>, rồi nhấn <strong>Lưu &amp; Kiểm tra kết nối SMTP</strong>.</div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={smtpBusy}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" /> {smtpBusy ? 'Đang kiểm tra kết nối SMTP...' : 'Lưu & Kiểm tra kết nối SMTP'}
            </button>
          </div>
        </form>
      </div>

      {/* Email Logs & SMTP Test */}
      <div className="bg-white rounded-xl border border-slate-200/80 shadow-xs overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Mail className="w-4 h-4 text-blue-600" />
            <div>
              <h2 className="text-sm font-bold text-slate-900">Nhật ký gửi Email tự động</h2>
              <p className="text-xs text-slate-500">
                Tự động gửi tên đăng nhập và mật khẩu tạm thời khi cấp tài khoản hoặc đặt lại mật khẩu (mật khẩu SMTP_PASS cấu hình trong server/.env)
              </p>
            </div>
          </div>
          <form onSubmit={handleTestEmail} className="flex items-center gap-2">
            <input
              type="email"
              value={testEmail}
              onChange={(e) => setTestEmail(e.target.value)}
              placeholder={user.email || 'Email nhận kiểm thử...'}
              className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700"
            >
              <Send className="w-3.5 h-3.5" /> Gửi thử Email
            </button>
          </form>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="py-3 px-4">Thời gian</th>
                <th className="py-3 px-4">Người nhận</th>
                <th className="py-3 px-4">Loại thư</th>
                <th className="py-3 px-4">Trạng thái</th>
                <th className="py-3 px-4">Chi tiết</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {emailLogs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-slate-500">
                    Chưa có lịch sử gửi email nào.
                  </td>
                </tr>
              ) : (
                emailLogs.map((el) => (
                  <tr key={el.EmailLogId}>
                    <td className="py-3 px-4 whitespace-nowrap">{new Date(el.CreatedAt).toLocaleString('vi-VN')}</td>
                    <td className="py-3 px-4 font-medium">{el.RecipientEmail}</td>
                    <td className="py-3 px-4">
                      {el.EmailType === 'ACCOUNT_CREATED'
                        ? 'Cấp tài khoản mới'
                        : el.EmailType === 'PASSWORD_RESET'
                        ? 'Đặt lại mật khẩu'
                        : el.EmailType === 'PASSWORD_RECOVERY'
                        ? 'Khôi phục mật khẩu'
                        : 'Kiểm thử kết nối'}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                          el.Status === 'SENT'
                            ? 'bg-emerald-50 text-emerald-700'
                            : el.Status === 'SMTP_NOT_CONFIGURED'
                            ? 'bg-amber-50 text-amber-700'
                            : 'bg-rose-50 text-rose-700'
                        }`}
                      >
                        {el.Status === 'SENT'
                          ? 'Đã gửi'
                          : el.Status === 'SMTP_NOT_CONFIGURED'
                          ? 'Chưa cấu hình SMTP'
                          : 'Gửi lỗi'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-slate-500 max-w-sm truncate">{el.ErrorMessage || el.MessageId || 'Thành công'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
