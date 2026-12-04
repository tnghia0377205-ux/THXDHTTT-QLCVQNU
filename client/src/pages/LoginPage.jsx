import React, { useState } from 'react';
import { Lock, User, ShieldCheck, KeyRound, ArrowLeft, CheckCircle2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiFetch } from '../api/client';

export default function LoginPage() {
  const { login } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [mfaRequired, setMfaRequired] = useState(false);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');

  // Forgot / Recovery Password flow
  const [mode, setMode] = useState('login'); // 'login' | 'forgot'
  const [recEmail, setRecEmail] = useState('');
  const [recToken, setRecToken] = useState('');
  const [recNewPass, setRecNewPass] = useState('');
  const [recStep, setRecStep] = useState(1);
  const [recMsg, setRecMsg] = useState('');

  async function handleSubmit(e) {
    e.preventDefault();
    setErr('');
    setLoading(true);
    try {
      const res = await login(username, password, mfaRequired ? mfaCode : undefined);
      if (res?.mfaRequired) {
        setMfaRequired(true);
      }
    } catch (ex) {
      setErr(ex.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleRequestRecovery(e) {
    e.preventDefault();
    setErr('');
    setRecMsg('');
    setLoading(true);
    try {
      const res = await apiFetch('/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ identifier: recEmail }),
      });
      setRecMsg(res.message);
      setRecStep(2);
    } catch (ex) {
      setErr(ex.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleResetWithToken(e) {
    e.preventDefault();
    setErr('');
    setRecMsg('');
    setLoading(true);
    try {
      const res = await apiFetch('/auth/reset-password-token', {
        method: 'POST',
        body: JSON.stringify({ identifier: recEmail, token: recToken, newPassword: recNewPass }),
      });
      setRecMsg(res.message);
      setRecStep(3);
    } catch (ex) {
      setErr(ex.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      className="min-h-screen relative flex items-center justify-center p-4 bg-cover bg-center bg-no-repeat"
      style={{ backgroundImage: "url('/images/qnu-campus.webp')" }}
    >
      {/* Institutional Navy Overlay for legibility */}
      <div className="absolute inset-0 bg-slate-950/60 backdrop-blur-[2px]" />

      <div className="relative z-10 w-full max-w-md bg-white/95 backdrop-blur-md rounded-2xl shadow-2xl border border-white/40 overflow-hidden">
        {/* Header with official QNU circular logo (Image 2) */}
        <div className="px-7 pt-7 pb-5 border-b border-slate-200/80 flex items-center gap-3.5 bg-white/80">
          <img
            src="/images/qnu-logo.jpg"
            alt="Logo Trường Đại học Quy Nhơn"
            className="w-12 h-12 rounded-full object-cover border border-slate-200 shadow-xs shrink-0 bg-white"
          />
          <div>
            <h1 className="text-lg font-bold text-slate-900 tracking-tight">Công văn số QNU</h1>
            <p className="text-xs text-slate-600 font-medium">
              Hệ thống Quản lý & Điều hành Văn bản · Trường ĐH Quy Nhơn
            </p>
          </div>
        </div>

        {mode === 'login' ? (
          <form onSubmit={handleSubmit} className="p-7 space-y-4">
            {err && (
              <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700 font-medium">
                {err}
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Tên đăng nhập hoặc Mã cán bộ
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  required
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15"
                  placeholder="Nhập tên đăng nhập hoặc mã cán bộ..."
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-xs font-semibold text-slate-700">Mật khẩu</label>
                <button
                  type="button"
                  onClick={() => {
                    setMode('forgot');
                    setErr('');
                    setRecMsg('');
                    setRecStep(1);
                  }}
                  className="text-[11px] font-semibold text-blue-600 hover:text-blue-700"
                >
                  Quên mật khẩu?
                </button>
              </div>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15"
                  placeholder="Nhập mật khẩu..."
                />
              </div>
            </div>

            {mfaRequired && (
              <div className="p-3.5 rounded-xl bg-blue-50 border border-blue-200 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-blue-900">
                  <ShieldCheck className="w-4 h-4" /> Xác thực đa yếu tố (TOTP / MFA)
                </div>
                <p className="text-[11px] text-blue-800">
                  Nhập mã 6 chữ số từ ứng dụng xác thực (Google Authenticator / Microsoft Authenticator).
                </p>
                <input
                  type="text"
                  required
                  inputMode="numeric"
                  maxLength={6}
                  value={mfaCode}
                  onChange={(e) => setMfaCode(e.target.value)}
                  placeholder="Nhập mã 6 số..."
                  className="w-full px-3 py-2 text-sm bg-white border border-blue-200 rounded-lg tracking-widest font-mono"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 rounded-lg bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 transition-colors shadow-sm disabled:opacity-50"
            >
              {loading ? 'Đang xác thực...' : 'Đăng nhập hệ thống'}
            </button>

            <div className="pt-3 border-t border-slate-200/80 text-center text-[11px] text-slate-500 leading-relaxed">
              Tài khoản nội bộ do Quản trị viên hệ thống cấp theo danh sách cán bộ Trường Đại học Quy Nhơn.
              Không hỗ trợ đăng ký tự do.
            </div>
          </form>
        ) : (
          <div className="p-7 space-y-4">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setErr('');
                setRecMsg('');
              }}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Quay lại đăng nhập
            </button>

            <div>
              <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-blue-600" /> Khôi phục mật khẩu nội bộ
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                Nhập tên đăng nhập, mã cán bộ hoặc email công vụ đã xác minh để nhận mã khôi phục.
              </p>
            </div>

            {err && <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700">{err}</div>}
            {recMsg && (
              <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-700 flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{recMsg}</span>
              </div>
            )}

            {recStep === 1 && (
              <form onSubmit={handleRequestRecovery} className="space-y-3">
                <input
                  type="text"
                  required
                  value={recEmail}
                  onChange={(e) => setRecEmail(e.target.value)}
                  placeholder="Mã cán bộ / Tên đăng nhập / Email @qnu.edu.vn"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700"
                >
                  {loading ? 'Đang xử lý...' : 'Gửi yêu cầu khôi phục'}
                </button>
              </form>
            )}

            {recStep === 2 && (
              <form onSubmit={handleResetWithToken} className="space-y-3">
                <input
                  type="text"
                  required
                  value={recToken}
                  onChange={(e) => setRecToken(e.target.value)}
                  placeholder="Nhập mã khôi phục 6 số đã nhận qua Email/SMS..."
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono"
                />
                <input
                  type="password"
                  required
                  value={recNewPass}
                  onChange={(e) => setRecNewPass(e.target.value)}
                  placeholder="Mật khẩu mới (tối thiểu 8 ký tự, hoa/thường/số/ký tự đặc biệt)"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700"
                >
                  {loading ? 'Đang đặt lại...' : 'Xác nhận đặt lại mật khẩu'}
                </button>
              </form>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
