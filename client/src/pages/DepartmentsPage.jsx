import React, { useEffect, useState } from 'react';
import { Building2, Plus, Edit3, GitMerge, ShieldCheck, Trash2 } from 'lucide-react';
import { apiFetch } from '../api/client';
import { useAuth } from '../context/AuthContext';

export default function DepartmentsPage({ searchQuery = '' }) {
  const { user } = useAuth();
  const isAdmin = user?.roleCode === 'ADMIN';
  const [depts, setDepts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({
    code: '',
    name: '',
    unitType: 'Phòng ban',
    parentId: '',
    isCentralDocHub: false,
    roleDescription: '',
  });
  const [err, setErr] = useState('');
  const [pageErr, setPageErr] = useState('');
  const [msg, setMsg] = useState('');

  async function load() {
    setLoading(true);
    try {
      const res = await apiFetch('/departments');
      setDepts(res.departments || []);
    } catch {}
    setLoading(false);
  }

  useEffect(() => {
    load();
  }, []);

  function openNew() {
    setEditing(null);
    setForm({
      code: '',
      name: '',
      unitType: 'Phòng ban',
      parentId: depts[0]?.DepartmentId || '',
      isCentralDocHub: false,
      roleDescription: '',
    });
    setErr('');
    setShowModal(true);
  }

  function openEdit(d) {
    setEditing(d);
    setForm({
      code: d.Code,
      name: d.Name,
      unitType: d.UnitType,
      parentId: d.ParentId || '',
      isCentralDocHub: Boolean(d.IsCentralDocHub),
      roleDescription: d.RoleDescription || '',
    });
    setErr('');
    setShowModal(true);
  }

  async function handleSave(e) {
    e.preventDefault();
    setErr('');
    try {
      const payload = {
        ...form,
        parentId: form.parentId ? Number(form.parentId) : null,
      };
      if (editing) {
        await apiFetch(`/departments/${editing.DepartmentId}`, { method: 'PUT', body: JSON.stringify(payload) });
      } else {
        await apiFetch('/departments', { method: 'POST', body: JSON.stringify(payload) });
      }
      setShowModal(false);
      load();
    } catch (ex) {
      setErr(ex.message);
    }
  }

  async function deactivateOrMerge(d) {
    const mergeId = window.prompt(
      `Vô hiệu hóa đơn vị "${d.Name}" (bảo toàn lịch sử).\nNếu muốn sáp nhập cán bộ sang đơn vị khác, nhập ID đơn vị đích (để trống nếu chỉ vô hiệu hóa):`
    );
    if (mergeId === null) return;
    setPageErr('');
    setMsg('');
    try {
      const res = await apiFetch(`/departments/${d.DepartmentId}/deactivate`, {
        method: 'POST',
        body: JSON.stringify({ mergeIntoDepartmentId: mergeId ? Number(mergeId) : null }),
      });
      setMsg(res.message);
      load();
    } catch (ex) {
      setPageErr(ex.message);
    }
  }

  async function deleteDepartment(d) {
    if (
      !window.confirm(
        `Xác nhận XÓA VĨNH VIỄN đơn vị "${d.Name}" (${d.Code})?\nLưu ý: Hệ thống chỉ cho phép xóa khi đơn vị không còn cán bộ, đơn vị con hoặc công văn liên quan.`
      )
    )
      return;
    setPageErr('');
    setMsg('');
    try {
      const res = await apiFetch(`/departments/${d.DepartmentId}`, { method: 'DELETE' });
      setMsg(res.message);
      load();
    } catch (ex) {
      setPageErr(ex.message);
    }
  }

  const filtered = depts.filter((d) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      d.Code?.toLowerCase().includes(q) ||
      d.Name?.toLowerCase().includes(q) ||
      d.UnitType?.toLowerCase().includes(q) ||
      d.HeadName?.toLowerCase().includes(q) ||
      d.RoleDescription?.toLowerCase().includes(q)
    );
  });

  const centralHub = depts.find((d) => d.IsCentralDocHub);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Quản lý Đơn vị & Cơ cấu tổ chức</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Cơ cấu Ban Giám hiệu, Khoa, Phòng ban, Trung tâm trực thuộc Trường Đại học Quy Nhơn
          </p>
        </div>
        {isAdmin && (
          <button
            onClick={openNew}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700"
          >
            <Plus className="w-4 h-4" /> Thêm đơn vị mới
          </button>
        )}
      </div>

      {pageErr && <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700">{pageErr}</div>}
      {msg && <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-700">{msg}</div>}

      {centralHub && (
        <div className="p-4 rounded-xl bg-blue-50/80 border border-blue-200 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <div className="text-sm font-bold text-blue-950">
                Đơn vị quản lý toàn bộ công văn: {centralHub.Name}
              </div>
              <div className="text-xs text-blue-800 mt-0.5">
                {centralHub.RoleDescription || 'Đơn vị đầu mối tiếp nhận, đăng ký, điều phối, phát hành và lưu trữ toàn bộ công văn.'}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-4 text-xs shrink-0">
            <div className="px-3 py-1.5 rounded-lg bg-white border border-blue-200 text-center">
              <div className="text-slate-500">Văn bản đến</div>
              <div className="font-bold text-blue-700 text-sm">{centralHub.IncomingDocCount ?? 0}</div>
            </div>
            <div className="px-3 py-1.5 rounded-lg bg-white border border-blue-200 text-center">
              <div className="text-slate-500">Văn bản đi</div>
              <div className="font-bold text-indigo-700 text-sm">{centralHub.OutgoingDocCount ?? 0}</div>
            </div>
            <div className="px-3 py-1.5 rounded-lg bg-white border border-blue-200 text-center">
              <div className="text-slate-500">Tổng toàn trường</div>
              <div className="font-bold text-slate-900 text-sm">{centralHub.DocumentCount ?? 0}</div>
            </div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {loading ? (
          <div className="col-span-full py-10 text-center text-sm text-slate-500">Đang tải cơ cấu đơn vị...</div>
        ) : (
          filtered.map((d) => (
            <div
              key={d.DepartmentId}
              className={`bg-white p-5 rounded-xl border shadow-xs space-y-3 ${
                d.IsCentralDocHub
                  ? 'border-blue-300 ring-1 ring-blue-100'
                  : d.IsActive
                  ? 'border-slate-200/80'
                  : 'border-slate-200 opacity-60'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div
                    className={`w-9 h-9 rounded-lg flex items-center justify-center ${
                      d.IsCentralDocHub ? 'bg-blue-600 text-white' : 'bg-blue-50 text-blue-600'
                    }`}
                  >
                    <Building2 className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="text-xs font-bold text-blue-700 flex items-center gap-1.5">
                      <span>#{d.DepartmentId} · {d.Code}</span>
                      {d.IsCentralDocHub && (
                        <span className="px-1.5 py-0.5 text-[10px] rounded bg-blue-100 text-blue-800">
                          Quản lý toàn bộ công văn
                        </span>
                      )}
                    </div>
                    <div className="text-sm font-bold text-slate-900">{d.Name}</div>
                  </div>
                </div>
                <span className="px-2 py-0.5 text-[11px] font-medium rounded bg-slate-100 text-slate-700 shrink-0">
                  {d.UnitType}
                </span>
              </div>

              <div className="text-xs text-slate-500 space-y-1">
                {d.RoleDescription && <div className="text-slate-700">{d.RoleDescription}</div>}
                <div>Trực thuộc: {d.ParentName || 'Cấp Trường'}</div>
                <div>Trưởng đơn vị: {d.HeadName || 'Chưa gán'}</div>
              </div>

              <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 text-center text-xs">
                <div>
                  <div className="text-slate-400">Cán bộ</div>
                  <div className="font-bold text-slate-900">{d.StaffCount}</div>
                </div>
                <div>
                  <div className="text-slate-400">{d.IsCentralDocHub ? 'Tổng công văn' : 'Công văn'}</div>
                  <div className="font-bold text-slate-900">{d.DocumentCount}</div>
                </div>
                <div>
                  <div className="text-slate-400">Việc đang mở</div>
                  <div className="font-bold text-blue-700">{d.ActiveTaskCount}</div>
                </div>
              </div>

              {isAdmin && (d.IsActive || !d.IsCentralDocHub) && (
                <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-slate-100">
                  {d.IsActive && (
                    <button
                      onClick={() => openEdit(d)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-md border border-slate-200 hover:bg-slate-50"
                    >
                      <Edit3 className="w-3 h-3" /> Sửa
                    </button>
                  )}
                  {d.IsActive && !d.IsCentralDocHub && (
                    <button
                      onClick={() => deactivateOrMerge(d)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-md border border-amber-200 text-amber-700 hover:bg-amber-50"
                    >
                      <GitMerge className="w-3 h-3" /> Sáp nhập / Ngưng
                    </button>
                  )}
                  {!d.IsCentralDocHub && (
                    <button
                      onClick={() => deleteDepartment(d)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-md border border-rose-200 text-rose-700 hover:bg-rose-50"
                    >
                      <Trash2 className="w-3 h-3" /> Xóa
                    </button>
                  )}
                </div>
              )}
            </div>
          ))
        )}
      </div>

      {showModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form onSubmit={handleSave} className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-md p-6 space-y-4">
            <h3 className="text-base font-bold text-slate-900">{editing ? 'Cập nhật đơn vị' : 'Thêm đơn vị mới'}</h3>
            {err && <div className="p-2.5 rounded-lg bg-rose-50 text-xs text-rose-700">{err}</div>}
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Mã đơn vị duy nhất *</label>
              <input
                type="text"
                required
                value={form.code}
                onChange={(e) => setForm({ ...form, code: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                placeholder="VD: PHC_TH"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Tên đơn vị *</label>
              <input
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Chức năng / Vai trò đơn vị</label>
              <input
                type="text"
                value={form.roleDescription}
                onChange={(e) => setForm({ ...form, roleDescription: e.target.value })}
                placeholder="VD: Đơn vị đầu mối quản lý toàn bộ công văn..."
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Loại đơn vị</label>
                <select
                  value={form.unitType}
                  onChange={(e) => setForm({ ...form, unitType: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  <option value="Ban Giám hiệu">Ban Giám hiệu</option>
                  <option value="Phòng ban">Phòng ban</option>
                  <option value="Khoa">Khoa</option>
                  <option value="Trung tâm">Trung tâm</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Đơn vị cấp trên</label>
                <select
                  value={form.parentId}
                  onChange={(e) => setForm({ ...form, parentId: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  <option value="">-- Cấp trường --</option>
                  {depts.map((d) => (
                    <option key={d.DepartmentId} value={d.DepartmentId}>
                      {d.Name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={form.isCentralDocHub}
                onChange={(e) => setForm({ ...form, isCentralDocHub: e.target.checked })}
              />
              Đánh dấu là đơn vị đầu mối quản lý toàn bộ công văn
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowModal(false)} className="px-4 py-2 text-xs rounded-lg border border-slate-200">
                Hủy
              </button>
              <button type="submit" className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 text-white">
                Lưu đơn vị
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
