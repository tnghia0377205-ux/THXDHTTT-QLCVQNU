import React, { useEffect, useState } from 'react';
import { X, Shield, KeyRound, Smartphone, Mail, Monitor, LogOut, CheckCircle2, QrCode } from 'lucide-react';
import { apiFetch } from '../api/client';
import { useAuth } from '../context/AuthContext';

export default function SecurityModal({ open, forcePasswordChange = false, onClose }) {
  const { user, refreshUser, logout } = useAuth();
  const [tab, setTab] = useState('password');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const [currPass, setCurrPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [confirmPass, setConfirmPass] = useState('');

  const [mfaPass, setMfaPass] = useState('');
  const [totpSetup, setTotpSetup] = useState(null);
  const [totpCode, setTotpCode] = useState('');

  const [verifyChannel, setVerifyChannel] = useState('EMAIL');
  const [otpCode, setOtpCode] = useState('');

  const [sessions, setSessions] = useState([]);
  const [currentSid, setCurrentSid] = useState('');

  async function loadSessions() {
    try {
      const res = await apiFetch('/auth/sessions');
      setSessions(res.sessions || []);
      setCurrentSid(res.currentSessionId || '');
    } catch {}
  }

  useEffect(() => {
    if (open && tab === 'sessions') loadSessions();
  }, [open, tab]);

  if (!open) return null;

  async function handleChangePassword(e) {
    e.preventDefault();
    setErr('');
    setMsg('');
    if (newPass !== confirmPass) {
      return setErr('Mật khẩu xác nhận không khớp.');
    }
    try {
      const res = await apiFetch('/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword: currPass, newPassword: newPass }),
      });
      setMsg(res.message);
      setCurrPass('');
      setNewPass('');
      setConfirmPass('');
      await refreshUser();
    } catch (ex) {
      setErr(ex.message);
    }
  }

  async function startTotpSetup() {
    setErr('');
    setMsg('');
    try {
      const res = await apiFetch('/auth/mfa/setup', { method: 'POST' });
      setTotpSetup(res);
    } catch (ex) {
      setErr(ex.message);
    }
  }

  async function confirmTotp(e) {
    e.preventDefault();
    setErr('');
    setMsg('');
    try {
      const res = await apiFetch('/auth/mfa/confirm', {
        method: 'POST',
        body: JSON.stringify({ totpCode, currentPassword: mfaPass }),
      });
      setMsg(res.message);
      setTotpSetup(null);
      setTotpCode('');
      setMfaPass('');
      await refreshUser();
    } catch (ex) {
      setErr(ex.message);
    }
  }

  async function disableTotp() {
    setErr('');
    setMsg('');
    try {
      const res = await apiFetch('/auth/mfa/disable', {
        method: 'POST',
        body: JSON.stringify({ currentPassword: mfaPass }),
      });
      setMsg(res.message);
      setMfaPass('');
      await refreshUser();
    } catch (ex) {
      setErr(ex.message);
    }
  }

  async function requestOtp(channel) {
    setErr('');
    setMsg('');
    setVerifyChannel(channel);
    try {
      const res = await apiFetch('/auth/request-verification', {
        method: 'POST',
        body: JSON.stringify({ channel }),
      });
      setMsg(res.message);
    } catch (ex) {
      setErr(ex.message);
    }
  }

  async function submitOtp(e) {
    e.preventDefault();
    setErr('');
    setMsg('');
    try {
      const res = await apiFetch('/auth/verify-identity', {
        method: 'POST',
        body: JSON.stringify({ channel: verifyChannel, code: otpCode }),
      });
      setMsg(res.message);
      setOtpCode('');
      await refreshUser();
    } catch (ex) {
      setErr(ex.message);
    }
  }

  async function revokeSession(sid) {
    try {
      await apiFetch(`/auth/sessions/${sid}`, { method: 'DELETE' });
      loadSessions();
    } catch (ex) {
      setErr(ex.message);
    }
  }

  async function logoutAll() {
    try {
      await apiFetch('/auth/logout-all', { method: 'POST' });
      await logout();
    } catch (ex) {
      setErr(ex.message);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Shield className="w-5 h-5 text-blue-600" />
            <div>
              <h3 className="text-base font-bold text-slate-900">
                {forcePasswordChange ? 'Bắt buộc đổi mật khẩu lần đầu' : 'Bảo mật tài khoản & Phiên đăng nhập'}
              </h3>
              <p className="text-xs text-slate-500">
                {user?.fullName} ({user?.staffCode})
              </p>
            </div>
          </div>
          {!forcePasswordChange && (
            <button onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100">
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        {!forcePasswordChange && (
          <div className="px-6 pt-3 border-b border-slate-100 flex gap-2">
            {[
              { id: 'password', label: 'Đổi mật khẩu', icon: KeyRound },
              { id: 'identity', label: 'MFA TOTP & Xác minh', icon: Smartphone },
              { id: 'sessions', label: 'Phiên & Thiết bị', icon: Monitor },
            ].map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  onClick={() => {
                    setTab(t.id);
                    setErr('');
                    setMsg('');
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border-b-2 transition-colors ${
                    tab === t.id ? 'border-blue-600 text-blue-600' : 'border-transparent text-slate-500 hover:text-slate-700'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {t.label}
                </button>
              );
            })}
          </div>
        )}

        <div className="p-6 max-h-[70vh] overflow-y-auto space-y-4">
          {forcePasswordChange && (
            <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-800">
              Theo chính sách bảo mật QNU, bạn bắt buộc đổi mật khẩu khởi tạo trước khi truy cập các chức năng nghiệp vụ.
            </div>
          )}

          {err && <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700">{err}</div>}
          {msg && <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-700">{msg}</div>}

          {(tab === 'password' || forcePasswordChange) && (
            <form onSubmit={handleChangePassword} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Mật khẩu hiện tại</label>
                <input
                  type="password"
                  required
                  value={currPass}
                  onChange={(e) => setCurrPass(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-blue-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Mật khẩu mới (tối thiểu 8 ký tự, gồm hoa, thường, số, ký tự đặc biệt)
                </label>
                <input
                  type="password"
                  required
                  value={newPass}
                  onChange={(e) => setNewPass(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-blue-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Xác nhận mật khẩu mới</label>
                <input
                  type="password"
                  required
                  value={confirmPass}
                  onChange={(e) => setConfirmPass(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-blue-500"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                {forcePasswordChange && (
                  <button
                    type="button"
                    onClick={logout}
                    className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50"
                  >
                    Đăng xuất
                  </button>
                )}
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700"
                >
                  Cập nhật mật khẩu
                </button>
              </div>
            </form>
          )}

          {!forcePasswordChange && tab === 'identity' && (
            <div className="space-y-5">
              {/* Email & Phone verification */}
              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-3">
                <div className="text-sm font-semibold text-slate-900">Xác minh Email & Số điện thoại (E.164)</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-3 bg-white rounded-lg border border-slate-200 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-xs font-medium text-slate-700">
                        <Mail className="w-3.5 h-3.5" /> {user?.email}
                      </div>
                      <div className="text-[11px] mt-1">
                        {user?.emailVerified ? (
                          <span className="text-emerald-600 font-medium inline-flex items-center gap-1">
                            <CheckCircle2 className="w-3 h-3" /> Đã xác minh
                          </span>
                        ) : (
                          <span className="text-amber-600 font-medium">Chưa xác minh</span>
                        )}
                      </div>
                    </div>
                    {!user?.emailVerified && (
                      <button
                        onClick={() => requestOtp('EMAIL')}
                        className="px-2.5 py-1 text-xs font-semibold rounded-md bg-blue-50 text-blue-700 hover:bg-blue-100"
                      >
                        Gửi mã
                      </button>
                    )}
                  </div>

                  <div className="p-3 bg-white rounded-lg border border-slate-200 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-xs font-medium text-slate-700">
                        <Smartphone className="w-3.5 h-3.5" /> {user?.phone}
                      </div>
                      <div className="text-[11px] mt-1">
                        {user?.phoneVerified ? (
                          <span className="text-emerald-600 font-medium inline-flex items-center gap-1">
                            <CheckCircle2 className="w-3 h-3" /> Đã xác minh
                          </span>
                        ) : (
                          <span className="text-amber-600 font-medium">Chưa xác minh</span>
                        )}
                      </div>
                    </div>
                    {!user?.phoneVerified && (
                      <button
                        onClick={() => requestOtp('PHONE')}
                        className="px-2.5 py-1 text-xs font-semibold rounded-md bg-blue-50 text-blue-700 hover:bg-blue-100"
                      >
                        Gửi OTP
                      </button>
                    )}
                  </div>
                </div>

                <form onSubmit={submitOtp} className="flex gap-2">
                  <input
                    type="text"
                    placeholder={`Nhập mã OTP 6 số đã gửi qua ${verifyChannel}...`}
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value)}
                    className="flex-1 px-3 py-1.5 text-sm border border-slate-200 rounded-lg"
                  />
                  <button
                    type="submit"
                    className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-900 text-white hover:bg-slate-800"
                  >
                    Xác nhận mã
                  </button>
                </form>
              </div>

              {/* Real TOTP MFA (RFC 6238) */}
              <div className="p-4 rounded-xl border border-slate-200 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-sm font-semibold text-slate-900">Xác thực hai lớp (TOTP)</div>
                    <div className="text-xs text-slate-500">
                      Hỗ trợ ứng dụng xác thực di động (Google hoặc Microsoft Authenticator)
                    </div>
                  </div>
                  <span
                    className={`px-2.5 py-0.5 text-xs font-semibold rounded-full ${
                      user?.mfaEnabled ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {user?.mfaEnabled ? 'Đang bật' : 'Đang tắt'}
                  </span>
                </div>

                {!user?.mfaEnabled ? (
                  !totpSetup ? (
                    <button
                      onClick={startTotpSetup}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700"
                    >
                      <QrCode className="w-4 h-4" /> Thiết lập khóa TOTP
                    </button>
                  ) : (
                    <form onSubmit={confirmTotp} className="space-y-3 p-3 rounded-lg bg-slate-50 border border-slate-200">
                      <div className="text-xs text-slate-700">
                        Thêm khóa bí mật sau vào ứng dụng Authenticator:
                        <div className="mt-1 p-2 bg-white border border-slate-200 rounded font-mono text-xs font-bold select-all">
                          {totpSetup.secret}
                        </div>
                        <div className="mt-1 text-[11px] text-slate-400 break-all">{totpSetup.otpauthUri}</div>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          type="password"
                          required
                          placeholder="Mật khẩu hiện tại..."
                          value={mfaPass}
                          onChange={(e) => setMfaPass(e.target.value)}
                          className="px-3 py-1.5 text-sm bg-white border border-slate-200 rounded-lg"
                        />
                        <input
                          type="text"
                          required
                          maxLength={6}
                          placeholder="Mã TOTP 6 số từ app..."
                          value={totpCode}
                          onChange={(e) => setTotpCode(e.target.value)}
                          className="px-3 py-1.5 text-sm bg-white border border-slate-200 rounded-lg font-mono"
                        />
                      </div>
                      <button type="submit" className="px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 text-white">
                        Xác nhận & Kích hoạt MFA
                      </button>
                    </form>
                  )
                ) : (
                  <div className="flex gap-2">
                    <input
                      type="password"
                      placeholder="Nhập mật khẩu hiện tại để tắt MFA..."
                      value={mfaPass}
                      onChange={(e) => setMfaPass(e.target.value)}
                      className="flex-1 px-3 py-1.5 text-sm border border-slate-200 rounded-lg"
                    />
                    <button
                      onClick={disableTotp}
                      className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-rose-600 text-white hover:bg-rose-700"
                    >
                      Tắt MFA
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {!forcePasswordChange && tab === 'sessions' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs text-slate-600">Danh sách phiên đăng nhập gần đây</span>
                <button
                  onClick={logoutAll}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100"
                >
                  <LogOut className="w-3.5 h-3.5" /> Đăng xuất mọi thiết bị
                </button>
              </div>
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                {sessions.map((s) => (
                  <div key={s.SessionId} className="p-3 bg-white flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900 truncate">
                        {s.DeviceInfo || 'Thiết bị không xác định'}
                        {s.SessionId === currentSid && (
                          <span className="ml-2 px-1.5 py-0.5 text-[10px] rounded bg-blue-50 text-blue-700">
                            Phiên hiện tại
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        IP: {s.IpAddress} · Dùng lần cuối: {new Date(s.LastUsedAt).toLocaleString('vi-VN')}
                      </div>
                    </div>
                    {s.IsRevoked ? (
                      <span className="text-[11px] font-medium text-slate-400">Đã thu hồi</span>
                    ) : (
                      <button
                        onClick={() => revokeSession(s.SessionId)}
                        className="px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 text-slate-700 hover:bg-slate-50"
                      >
                        Thu hồi
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
