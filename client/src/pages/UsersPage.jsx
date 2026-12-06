import React, { useEffect, useState } from 'react';
import { UserPlus, Edit3, Unlock, KeyRound, History, UserX, UserCheck, Monitor, Copy, Mail, Trash2 } from 'lucide-react';
import { apiFetch } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { ROLE_LABELS, RoleBadge } from '../components/StatusBadge';

export default function UsersPage({ searchQuery = '' }) {
  const { user: currentUser } = useAuth();
  const [tab, setTab] = useState('users'); // 'users' | 'sessions'
  const [users, setUsers] = useState([]);
  const [staffRegistry, setStaffRegistry] = useState([]);
  const [depts, setDepts] = useState([]);
  const [allSessions, setAllSessions] = useState([]);
  const [roleFilter, setRoleFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const [oneTimeSecret, setOneTimeSecret] = useState(null);
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({
    staffCode: '',
    fullName: '',
    email: '',
    phone: '',
    position: '',
    departmentId: '',
    roleCode: 'CHUYEN_VIEN',
    syncStaffRegistry: false,
    changeReason: '',
  });

  const [historyData, setHistoryData] = useState(null);

  async function load() {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (searchQuery) qs.set('search', searchQuery);
      if (roleFilter) qs.set('role', roleFilter);
      const [uRes, dRes, regRes] = await Promise.all([
        apiFetch(`/users?${qs.toString()}`),
        apiFetch('/departments'),
        apiFetch('/users/staff-registry'),
      ]);
      setUsers(uRes.users || []);
      setDepts(dRes.departments || []);
      setStaffRegistry(regRes.staff || []);
    } catch (ex) {
      setErr(ex.message);
    }
    setLoading(false);
  }

  async function loadSessions() {
    try {
      const res = await apiFetch('/users/sessions/all');
      setAllSessions(res.sessions || []);
    } catch {}
  }

  useEffect(() => {
    if (tab === 'users') load();
    else loadSessions();
  }, [tab, roleFilter, searchQuery]);

  function openNew() {
    setEditing(null);
    setForm({
      staffCode: '',
      fullName: '',
      email: '',
      phone: '',
      position: '',
      departmentId: depts[0]?.DepartmentId || '',
      roleCode: 'CHUYEN_VIEN',
      syncStaffRegistry: false,
      changeReason: '',
    });
    setErr('');
    setShowModal(true);
  }

  function pickFromRegistry(staffCode) {
    const rec = staffRegistry.find((s) => s.StaffCode === staffCode);
    if (!rec) return;
    setForm((f) => ({
      ...f,
      staffCode: rec.StaffCode,
      fullName: rec.FullName,
      email: rec.OfficialEmail || '',
      phone: rec.OfficialPhone || '',
      position: rec.Position || '',
      departmentId: rec.DepartmentId || f.departmentId,
      syncStaffRegistry: false,
    }));
  }

  function openEdit(u) {
    setEditing(u);
    setForm({
      staffCode: u.StaffCode,
      fullName: u.FullName,
      email: u.Email,
      phone: u.Phone,
      position: u.Position || '',
      departmentId: u.DepartmentId || '',
      roleCode: u.RoleCode,
      syncStaffRegistry: false,
      changeReason: '',
    });
    setErr('');
    setShowModal(true);
  }

  async function handleSave(e) {
    e.preventDefault();
    setErr('');
    setMsg('');
    try {
      if (editing) {
        const res = await apiFetch(`/users/${editing.UserId}`, {
          method: 'PUT',
          body: JSON.stringify({
            fullName: form.fullName,
            email: form.email,
            phone: form.phone,
            position: form.position,
            departmentId: Number(form.departmentId),
            roleCode: form.roleCode,
            changeReason: form.changeReason,
          }),
        });
        setMsg(res.message);
      } else {
        const res = await apiFetch('/users', {
          method: 'POST',
          body: JSON.stringify({
            staffCode: form.staffCode,
            fullName: form.fullName,
            email: form.email,
            phone: form.phone,
            position: form.position,
            departmentId: Number(form.departmentId),
            roleCode: form.roleCode,
            syncStaffRegistry: form.syncStaffRegistry,
          }),
        });
        setMsg(res.message);
        if (res.oneTimeInitialPassword) {
          setOneTimeSecret({
            username: res.user.Username,
            email: res.user.Email,
            password: res.oneTimeInitialPassword,
            emailDelivery: res.emailDelivery,
          });
        }
      }
      setShowModal(false);
      load();
    } catch (ex) {
      setErr(ex.message);
    }
  }

  async function toggleStatus(u, opts) {
    if (!window.confirm(`Xác nhận thao tác với tài khoản ${u.Username}?`)) return;
    try {
      const res = await apiFetch(`/users/${u.UserId}/status`, {
        method: 'PATCH',
        body: JSON.stringify(opts),
      });
      setMsg(res.message);
      load();
    } catch (ex) {
      setErr(ex.message);
    }
  }

  async function resetPass(u) {
    if (!window.confirm(`Sinh mật khẩu tạm ngẫu nhiên mới và thu hồi các phiên của ${u.Username}?`)) return;
    try {
      const res = await apiFetch(`/users/${u.UserId}/reset-password`, { method: 'POST', body: JSON.stringify({}) });
      setMsg(res.message);
      if (res.oneTimePassword) {
        setOneTimeSecret({
          username: u.Username,
          email: u.Email,
          password: res.oneTimePassword,
          emailDelivery: res.emailDelivery,
        });
      }
    } catch (ex) {
      setErr(ex.message);
    }
  }

  async function resendCredentials(u) {
    if (!u.Email) {
      setErr(`Tài khoản ${u.Username} chưa có địa chỉ email.`);
      return;
    }
    if (!window.confirm(`Sinh mật khẩu tạm mới và gửi email thông tin đăng nhập tới ${u.Email}?`)) return;
    setErr('');
    setMsg('');
    try {
      const res = await apiFetch(`/users/${u.UserId}/resend-credentials`, { method: 'POST', body: JSON.stringify({}) });
      if (res.emailDelivery?.sent) {
        setMsg(res.message);
      } else {
        setErr(res.emailDelivery?.detail || res.message);
      }
      if (res.oneTimePassword) {
        setOneTimeSecret({
          username: u.Username,
          email: u.Email,
          password: res.oneTimePassword,
          emailDelivery: res.emailDelivery,
        });
      }
    } catch (ex) {
      setErr(ex.message);
    }
  }

  async function deleteUser(u) {
    if (
      !window.confirm(
        `Xác nhận XÓA VĨNH VIỄN tài khoản "${u.Username}" (${u.FullName})?\nLưu ý: Hệ thống chỉ cho phép xóa khi tài khoản chưa phát sinh dữ liệu công văn/xử lý/ký duyệt.`
      )
    )
      return;
    setErr('');
    setMsg('');
    try {
      const res = await apiFetch(`/users/${u.UserId}`, { method: 'DELETE' });
      setMsg(res.message);
      load();
    } catch (ex) {
      setErr(ex.message);
    }
  }

  async function viewHistory(u) {
    try {
      const res = await apiFetch(`/users/${u.UserId}/history`);
      setHistoryData({ user: u, items: res.history || [] });
    } catch (ex) {
      setErr(ex.message);
    }
  }

  async function revokeAdminSession(sid) {
    await apiFetch(`/users/sessions/${sid}`, { method: 'DELETE' });
    loadSessions();
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Quản lý Người dùng & Định danh cán bộ</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Đối chiếu danh sách nhân sự QNU, chuẩn hóa SĐT E.164, sinh mật khẩu ngẫu nhiên một lần và quản lý phiên đăng nhập
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex rounded-lg border border-slate-200 bg-white p-1">
            <button
              onClick={() => setTab('users')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md ${tab === 'users' ? 'bg-slate-900 text-white' : 'text-slate-600'}`}
            >
              Tài khoản ({users.length})
            </button>
            <button
              onClick={() => setTab('sessions')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md inline-flex items-center gap-1 ${
                tab === 'sessions' ? 'bg-slate-900 text-white' : 'text-slate-600'
              }`}
            >
              <Monitor className="w-3.5 h-3.5" /> Giám sát phiên
            </button>
          </div>
          {tab === 'users' && (
            <button
              onClick={openNew}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700"
            >
              <UserPlus className="w-4 h-4" /> Cấp tài khoản nội bộ
            </button>
          )}
        </div>
      </div>

      {err && <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700">{err}</div>}
      {msg && <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-700">{msg}</div>}

      {oneTimeSecret && (
        <div className="p-4 rounded-xl bg-amber-50 border border-amber-300 space-y-1.5">
          <div className="flex items-center justify-between gap-3">
            <div className="text-xs text-amber-950">
              <strong>Thông tin tài khoản cấp tự động [{oneTimeSecret.username}]:</strong> Mật khẩu tạm{' '}
              <code className="px-2 py-0.5 rounded bg-white border border-amber-300 font-mono font-bold select-all">
                {oneTimeSecret.password}
              </code>{' '}
              (Bắt buộc đổi mật khẩu ở lần đăng nhập đầu tiên).
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={() => navigator.clipboard?.writeText(oneTimeSecret.password)}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded bg-white border border-amber-300"
              >
                <Copy className="w-3 h-3" /> Chép
              </button>
              <button onClick={() => setOneTimeSecret(null)} className="text-xs font-semibold text-amber-800">
                Đóng
              </button>
            </div>
          </div>
          {oneTimeSecret.emailDelivery && (
            <div
              className={`text-xs font-medium ${
                oneTimeSecret.emailDelivery.sent ? 'text-emerald-800' : 'text-rose-700'
              }`}
            >
              Trạng thái gửi email tới {oneTimeSecret.email}: {oneTimeSecret.emailDelivery.detail}
            </div>
          )}
        </div>
      )}

      {tab === 'users' ? (
        <>
          <div className="bg-white p-4 rounded-xl border border-slate-200/80 shadow-xs flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 flex-wrap">
              {[
                { id: '', label: 'Tất cả vai trò' },
                { id: 'ADMIN', label: 'Quản trị viên' },
                { id: 'VAN_THU', label: 'Văn thư' },
                { id: 'LANH_DAO', label: 'Lãnh đạo' },
                { id: 'CHUYEN_VIEN', label: 'Chuyên viên' },
              ].map((r) => (
                <button
                  key={r.id || 'all'}
                  onClick={() => setRoleFilter(r.id)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors ${
                    roleFilter === r.id
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {r.label}
                </button>
              ))}
            </div>
            {searchQuery && (
              <span className="text-xs text-slate-500">
                Đang lọc theo từ khóa: <strong className="text-slate-800">{searchQuery}</strong>
              </span>
            )}
          </div>

          <div className="bg-white rounded-xl border border-slate-200/80 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50/80 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="py-3 px-4 font-semibold">Mã CB & Tài khoản</th>
                    <th className="py-3 px-4 font-semibold">Họ tên & Liên hệ (E.164)</th>
                    <th className="py-3 px-4 font-semibold">Đơn vị & Chức vụ</th>
                    <th className="py-3 px-4 font-semibold">Vai trò</th>
                    <th className="py-3 px-4 font-semibold">Trạng thái</th>
                    <th className="py-3 px-4 font-semibold text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading ? (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-slate-500">
                        Đang tải danh sách tài khoản...
                      </td>
                    </tr>
                  ) : (
                    users.map((u) => {
                      const isLocked = u.LockedUntil && new Date(u.LockedUntil) > new Date();
                      return (
                        <tr key={u.UserId} className="hover:bg-slate-50">
                          <td className="py-3.5 px-4">
                            <div className="font-bold text-slate-900">{u.Username}</div>
                            <div className="text-[11px] text-blue-700 font-medium">{u.StaffCode}</div>
                          </td>
                          <td className="py-3.5 px-4">
                            <div className="font-semibold text-slate-900">{u.FullName}</div>
                            <div className="text-[11px] text-slate-500">
                              {u.Email} {u.EmailVerified ? '✓' : ''} · {u.Phone} {u.PhoneVerified ? '✓' : ''}
                            </div>
                          </td>
                          <td className="py-3.5 px-4">
                            <div className="font-medium text-slate-800">{u.DepartmentName || '—'}</div>
                            <div className="text-[11px] text-slate-500">{u.Position || '—'}</div>
                          </td>
                          <td className="py-3.5 px-4">
                            <RoleBadge role={u.RoleCode} />
                          </td>
                          <td className="py-3.5 px-4">
                            {!u.IsActive || u.AccountStatus === 'DISABLED' ? (
                              <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 font-medium">Vô hiệu hóa</span>
                            ) : isLocked ? (
                              <span className="px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 font-semibold">Tạm khóa</span>
                            ) : u.AccountStatus === 'PENDING_ACTIVATION' || u.MustChangePassword ? (
                              <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 font-semibold">Chờ kích hoạt</span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-semibold">Hoạt động</span>
                            )}
                          </td>
                          <td className="py-3.5 px-4 text-right whitespace-nowrap space-x-1">
                            <button onClick={() => openEdit(u)} title="Chỉnh sửa" className="p-1.5 rounded-md border border-slate-200 hover:bg-slate-100">
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button onClick={() => viewHistory(u)} title="Lịch sử đơn vị" className="p-1.5 rounded-md border border-slate-200 hover:bg-slate-100">
                              <History className="w-3.5 h-3.5" />
                            </button>
                            <button onClick={() => resetPass(u)} title="Đặt lại mật khẩu ngẫu nhiên" className="p-1.5 rounded-md border border-slate-200 hover:bg-amber-50 text-amber-700">
                              <KeyRound className="w-3.5 h-3.5" />
                            </button>
                            <button onClick={() => resendCredentials(u)} title="Cấp mật khẩu tạm mới & gửi lại email đăng nhập" className="p-1.5 rounded-md border border-slate-200 hover:bg-blue-50 text-blue-700">
                              <Mail className="w-3.5 h-3.5" />
                            </button>
                            {isLocked && (
                              <button onClick={() => toggleStatus(u, { unlock: true })} title="Mở khóa" className="p-1.5 rounded-md border border-slate-200 hover:bg-emerald-50 text-emerald-700">
                                <Unlock className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              onClick={() => toggleStatus(u, { isActive: !u.IsActive })}
                              title={u.IsActive ? 'Vô hiệu hóa tài khoản' : 'Kích hoạt lại'}
                              className={`p-1.5 rounded-md border border-slate-200 ${
                                u.IsActive ? 'text-rose-600 hover:bg-rose-50' : 'text-emerald-600 hover:bg-emerald-50'
                              }`}
                            >
                              {u.IsActive ? <UserX className="w-3.5 h-3.5" /> : <UserCheck className="w-3.5 h-3.5" />}
                            </button>
                            {u.UserId !== currentUser?.userId && u.Username?.toLowerCase() !== 'admin' && (
                              <button
                                onClick={() => deleteUser(u)}
                                title="Xóa vĩnh viễn tài khoản"
                                className="p-1.5 rounded-md border border-rose-200 text-rose-700 hover:bg-rose-50"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : (
        <div className="bg-white rounded-xl border border-slate-200/80 shadow-xs overflow-hidden">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="py-3 px-4">Tài khoản</th>
                <th className="py-3 px-4">Thiết bị</th>
                <th className="py-3 px-4">Địa chỉ IP</th>
                <th className="py-3 px-4">Hoạt động cuối</th>
                <th className="py-3 px-4 text-right">Trạng thái / Thu hồi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {allSessions.map((s) => (
                <tr key={s.SessionId}>
                  <td className="py-3 px-4 font-semibold">
                    {s.Username} <span className="text-slate-400">({ROLE_LABELS[s.RoleCode] || s.RoleCode})</span>
                  </td>
                  <td className="py-3 px-4 max-w-xs truncate text-slate-600">{s.DeviceInfo}</td>
                  <td className="py-3 px-4 font-mono">{s.IpAddress}</td>
                  <td className="py-3 px-4">{new Date(s.LastUsedAt).toLocaleString('vi-VN')}</td>
                  <td className="py-3 px-4 text-right">
                    {s.IsRevoked ? (
                      <span className="text-slate-400">Đã thu hồi</span>
                    ) : (
                      <button
                        onClick={() => revokeAdminSession(s.SessionId)}
                        className="px-2.5 py-1 rounded border border-rose-200 text-rose-700 hover:bg-rose-50"
                      >
                        Thu hồi phiên
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Create/Edit User Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form onSubmit={handleSave} className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-lg p-6 space-y-3.5">
            <h3 className="text-base font-bold text-slate-900">
              {editing ? `Chỉnh sửa tài khoản ${editing.Username}` : 'Cấp tài khoản cán bộ mới'}
            </h3>
            {err && <div className="p-2.5 rounded-lg bg-rose-50 text-xs text-rose-700">{err}</div>}

            {!editing && staffRegistry.filter((s) => !s.HasAccount).length > 0 && (
              <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-200 space-y-1.5">
                <label className="block text-[11px] font-semibold text-blue-900">
                  Chọn nhanh từ Danh sách nhân sự QNU chưa có tài khoản:
                </label>
                <select
                  onChange={(e) => pickFromRegistry(e.target.value)}
                  defaultValue=""
                  className="w-full px-3 py-1.5 text-xs bg-white border border-blue-200 rounded-lg"
                >
                  <option value="">-- Đối chiếu hồ sơ nhân sự --</option>
                  {staffRegistry
                    .filter((s) => !s.HasAccount)
                    .map((s) => (
                      <option key={s.StaffCode} value={s.StaffCode}>
                        {s.StaffCode} — {s.FullName} ({s.DepartmentName})
                      </option>
                    ))}
                </select>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Mã cán bộ *</label>
                <input
                  type="text"
                  required
                  disabled={Boolean(editing)}
                  value={form.staffCode}
                  onChange={(e) => setForm({ ...form, staffCode: e.target.value })}
                  placeholder="VD: QNU-CV003"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg disabled:bg-slate-100"
                />
                {!editing && form.staffCode && (
                  <div className="text-[11px] text-blue-600 mt-0.5">
                    Username tự động: {form.staffCode.trim().toLowerCase().replace(/[^a-z0-9_.-]/g, '_')}
                  </div>
                )}
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Họ và tên *</label>
                <input
                  type="text"
                  required
                  value={form.fullName}
                  onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Email công vụ *</label>
                <input
                  type="email"
                  required
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Số điện thoại (E.164) *</label>
                <input
                  type="text"
                  required
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  placeholder="0914... hoặc +84914..."
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Đơn vị công tác *</label>
                <select
                  required
                  value={form.departmentId}
                  onChange={(e) => setForm({ ...form, departmentId: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  {depts.map((d) => (
                    <option key={d.DepartmentId} value={d.DepartmentId}>
                      {d.Name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Vai trò hệ thống *</label>
                <select
                  value={form.roleCode}
                  onChange={(e) => setForm({ ...form, roleCode: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  <option value="CHUYEN_VIEN">Chuyên viên</option>
                  <option value="VAN_THU">Văn thư</option>
                  <option value="LANH_DAO">Lãnh đạo</option>
                  <option value="ADMIN">Quản trị viên</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Chức vụ hành chính</label>
                <input
                  type="text"
                  value={form.position}
                  onChange={(e) => setForm({ ...form, position: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
              {editing ? (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Lý do điều chuyển / đổi quyền</label>
                  <input
                    type="text"
                    value={form.changeReason}
                    onChange={(e) => setForm({ ...form, changeReason: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
              ) : (
                <div className="flex items-end pb-2">
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.syncStaffRegistry}
                      onChange={(e) => setForm({ ...form, syncStaffRegistry: e.target.checked })}
                    />
                    Bổ sung vào danh sách nhân sự nếu chưa có
                  </label>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button type="button" onClick={() => setShowModal(false)} className="px-4 py-2 text-xs rounded-lg border border-slate-200">
                Hủy
              </button>
              <button type="submit" className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 text-white">
                {editing ? 'Lưu cập nhật' : 'Cấp tài khoản & Sinh mật khẩu'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* History Modal */}
      {historyData && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-lg p-6 space-y-4">
            <h3 className="text-base font-bold text-slate-900">
              Lịch sử đơn vị, chức vụ & quyền hạn — {historyData.user.FullName}
            </h3>
            <div className="max-h-72 overflow-y-auto space-y-2">
              {historyData.items.length === 0 ? (
                <div className="text-xs text-slate-500">Chưa có biến động điều chuyển nào.</div>
              ) : (
                historyData.items.map((h) => (
                  <div key={h.HistoryId} className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs">
                    <div className="font-semibold text-slate-900">
                      {h.OldDepartmentName || 'Mới'} → {h.NewDepartmentName} · Quyền: {h.OldRoleCode || '—'} → {h.NewRoleCode}
                    </div>
                    <div className="text-slate-600 mt-0.5">
                      Chức vụ: {h.OldPosition || '—'} → {h.NewPosition || '—'} · Lý do: {h.Reason}
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      Người thực hiện: {h.ChangedByName || 'Hệ thống'} · {new Date(h.ChangedAt).toLocaleString('vi-VN')}
                    </div>
                  </div>
                ))
              )}
            </div>
            <div className="flex justify-end">
              <button onClick={() => setHistoryData(null)} className="px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 text-white">
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
