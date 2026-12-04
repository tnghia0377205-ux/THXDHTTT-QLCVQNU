import React, { useEffect, useState } from 'react';
import { Archive, RotateCcw, Eye } from 'lucide-react';
import { apiFetch } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { DocStatusBadge } from '../components/StatusBadge';

export default function ArchivePage({ searchQuery = '', onClearSearch, onOpenDoc }) {
  const { user } = useAuth();
  const [docs, setDocs] = useState([]);
  const [years, setYears] = useState([]);
  const [year, setYear] = useState('');
  const [direction, setDirection] = useState('');
  const [showDeleted, setShowDeleted] = useState(false);
  const [loading, setLoading] = useState(true);

  const canManageDeleted = ['ADMIN', 'VAN_THU'].includes(user?.roleCode);

  async function load() {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ deleted: String(showDeleted) });
      if (year) qs.set('year', year);
      if (direction) qs.set('direction', direction);
      if (searchQuery) qs.set('search', searchQuery);
      const res = await apiFetch(`/archive?${qs.toString()}`);
      setDocs(res.documents || []);
      setYears(res.years || []);
    } catch {}
    setLoading(false);
  }

  useEffect(() => {
    load();
  }, [year, direction, showDeleted, searchQuery]);

  async function restoreDoc(id) {
    try {
      await apiFetch(`/documents/${id}/restore`, { method: 'POST' });
      load();
    } catch (ex) {
      alert(ex.message);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Hồ sơ lưu trữ điện tử</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Tra cứu hồ sơ theo năm, mã hộp lưu trữ, thời hạn bảo quản và khôi phục văn bản xóa nhầm
          </p>
        </div>

        {canManageDeleted && (
          <div className="flex rounded-lg border border-slate-200 bg-white p-1">
            <button
              onClick={() => setShowDeleted(false)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md ${
                !showDeleted ? 'bg-slate-900 text-white' : 'text-slate-600'
              }`}
            >
              Hồ sơ lưu trữ
            </button>
            <button
              onClick={() => setShowDeleted(true)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md ${
                showDeleted ? 'bg-rose-600 text-white' : 'text-slate-600'
              }`}
            >
              Vùng khôi phục xóa nhầm
            </button>
          </div>
        )}
      </div>

      <div className="bg-white p-4 rounded-xl border border-slate-200/80 shadow-xs flex flex-wrap items-center gap-3">
        <select
          value={year}
          onChange={(e) => setYear(e.target.value)}
          className="min-w-[180px] flex-1 px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
        >
          <option value="">Tất cả năm lưu trữ</option>
          {years.map((y) => (
            <option key={y} value={y}>
              Năm {y}
            </option>
          ))}
        </select>
        <select
          value={direction}
          onChange={(e) => setDirection(e.target.value)}
          className="min-w-[180px] flex-1 px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
        >
          <option value="">Văn bản đến & Văn bản đi</option>
          <option value="INCOMING">Văn bản đến</option>
          <option value="OUTGOING">Văn bản đi</option>
        </select>
        {(searchQuery || year || direction) && (
          <button
            onClick={() => {
              onClearSearch?.();
              setYear('');
              setDirection('');
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Đặt lại
          </button>
        )}
      </div>

      <div className="bg-white rounded-xl border border-slate-200/80 shadow-xs overflow-hidden">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50/80 border-b border-slate-200 text-slate-600">
            <tr>
              <th className="py-3 px-4 font-semibold">Mã hồ sơ / Số hiệu</th>
              <th className="py-3 px-4 font-semibold">Trích yếu văn bản</th>
              <th className="py-3 px-4 font-semibold">Mã hộp & Thời hạn</th>
              <th className="py-3 px-4 font-semibold">Trạng thái</th>
              <th className="py-3 px-4 font-semibold text-right">Thao tác</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr>
                <td colSpan={5} className="py-10 text-center text-slate-500">
                  Đang tải hồ sơ...
                </td>
              </tr>
            ) : docs.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-10 text-center text-slate-500">
                  Không có hồ sơ nào.
                </td>
              </tr>
            ) : (
              docs.map((d) => (
                <tr key={d.DocumentId} className="hover:bg-slate-50">
                  <td className="py-3.5 px-4 font-bold text-blue-700">
                    {d.DocumentNumber || d.IncomingNumber || `#${d.DocumentId}`}
                  </td>
                  <td className="py-3.5 px-4 max-w-md">
                    <div className="font-semibold text-slate-900">{d.Title}</div>
                    <div className="text-[11px] text-slate-400">{d.DepartmentName || 'QNU'}</div>
                  </td>
                  <td className="py-3.5 px-4">
                    <span className="inline-flex items-center gap-1 font-medium text-slate-700">
                      <Archive className="w-3.5 h-3.5 text-slate-400" /> {d.ArchiveBoxCode || 'Kho số hóa'}
                    </span>
                    <div className="text-[11px] text-slate-400">Bảo quản: {d.RetentionYears} năm</div>
                  </td>
                  <td className="py-3.5 px-4">
                    <DocStatusBadge status={d.Status} />
                  </td>
                  <td className="py-3.5 px-4 text-right space-x-1.5">
                    <button
                      onClick={() => onOpenDoc(d.DocumentId)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 hover:bg-slate-100"
                    >
                      <Eye className="w-3.5 h-3.5" /> Xem
                    </button>
                    {showDeleted && canManageDeleted && (
                      <button
                        onClick={() => restoreDoc(d.DocumentId)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-600 text-white hover:bg-emerald-700"
                      >
                        <RotateCcw className="w-3.5 h-3.5" /> Khôi phục
                      </button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
