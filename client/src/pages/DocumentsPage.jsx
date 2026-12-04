import React, { useEffect, useState } from 'react';
import { Plus, Download, Paperclip, Trash2, Eye, RotateCcw } from 'lucide-react';
import { apiFetch, downloadSecureFile } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { ConfidentialityBadge, DOC_STATUS_LABELS, DocStatusBadge, UrgencyBadge } from '../components/StatusBadge';
import DocumentFormModal from '../components/DocumentFormModal';

const INCOMING_STATUSES = [
  'CHO_TIEP_NHAN',
  'DA_TIEP_NHAN',
  'CHO_PHAN_CONG',
  'DANG_XU_LY',
  'CHO_XAC_NHAN',
  'YEU_CAU_XU_LY_LAI',
  'DA_HOAN_THANH',
  'LUU_TRU',
];

const OUTGOING_STATUSES = [
  'DU_THAO',
  'CHO_PHE_DUYET',
  'YEU_CAU_CHINH_SUA',
  'DA_PHE_DUYET',
  'CHO_KY_SO',
  'DA_KY',
  'CHO_PHAT_HANH',
  'DA_PHAT_HANH',
  'THU_HOI',
  'LUU_TRU',
];

export default function DocumentsPage({ direction, searchQuery = '', onClearSearch, onOpenDoc }) {
  const { user } = useAuth();
  const [docs, setDocs] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [urgency, setUrgency] = useState('');
  const [confidentiality, setConfidentiality] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [loading, setLoading] = useState(true);

  const [formOpen, setFormOpen] = useState(false);
  const [editingDoc, setEditingDoc] = useState(null);

  useEffect(() => {
    setPage(1);
  }, [searchQuery, direction]);

  async function load() {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        direction,
        page: String(page),
        pageSize: '15',
      });
      if (searchQuery) qs.set('search', searchQuery);
      if (status) qs.set('status', status);
      if (urgency) qs.set('urgency', urgency);
      if (confidentiality) qs.set('confidentiality', confidentiality);
      if (fromDate) qs.set('fromDate', fromDate);
      if (toDate) qs.set('toDate', toDate);

      const [res, deptRes] = await Promise.all([apiFetch(`/documents?${qs.toString()}`), apiFetch('/departments')]);
      setDocs(res.documents || []);
      setTotal(res.total || 0);
      setDepartments(deptRes.departments || []);
    } catch {}
    setLoading(false);
  }

  useEffect(() => {
    load();
  }, [direction, page, searchQuery, status, urgency, confidentiality, fromDate, toDate]);

  async function handleSoftDelete(id) {
    if (!window.confirm('Đưa công văn này vào thùng rác chờ khôi phục?')) return;
    try {
      await apiFetch(`/documents/${id}`, { method: 'DELETE' });
      load();
    } catch (ex) {
      alert(ex.message);
    }
  }

  // Ma trận phân quyền chuẩn: chỉ Văn thư đăng ký văn bản đến; Chuyên viên/Văn thư soạn dự thảo văn bản đi
  const canCreate = direction === 'INCOMING' ? user?.roleCode === 'VAN_THU' : ['CHUYEN_VIEN', 'VAN_THU'].includes(user?.roleCode);
  const statuses = direction === 'INCOMING' ? INCOMING_STATUSES : OUTGOING_STATUSES;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            {direction === 'INCOMING' ? 'Quản lý Văn bản đến' : 'Quản lý Văn bản đi'}
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            {direction === 'INCOMING'
              ? 'Tiếp nhận, vào sổ đến, trình lãnh đạo phân công và theo dõi tiến độ xử lý'
              : 'Soạn thảo dự thảo, trình phê duyệt, ký số và cấp số phát hành điện tử'}
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={() => downloadSecureFile(`/documents/export/excel?direction=${direction}`, `So_${direction}_QNU.xlsx`)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
          >
            <Download className="w-3.5 h-3.5 text-emerald-600" /> Xuất sổ Excel
          </button>
          <button
            onClick={() => downloadSecureFile(`/documents/export/pdf?direction=${direction}`, `So_${direction}_QNU.pdf`)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
          >
            <Download className="w-3.5 h-3.5 text-rose-600" /> Xuất PDF
          </button>
          {canCreate && (
            <button
              onClick={() => {
                setEditingDoc(null);
                setFormOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 shadow-xs"
            >
              <Plus className="w-4 h-4" />
              {direction === 'INCOMING' ? 'Tiếp nhận văn bản đến' : 'Soạn dự thảo văn bản đi'}
            </button>
          )}
        </div>
      </div>

      {/* Filters (sử dụng chung thanh tìm kiếm trên Header) */}
      <div className="bg-white p-4 rounded-xl border border-slate-200/80 shadow-xs flex flex-wrap items-center gap-3">
        <select
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
          className="min-w-[190px] flex-1 px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
        >
          <option value="">Tất cả trạng thái</option>
          {statuses.map((s) => (
            <option key={s} value={s}>
              {DOC_STATUS_LABELS[s] || s}
            </option>
          ))}
        </select>
        <select
          value={urgency}
          onChange={(e) => {
            setUrgency(e.target.value);
            setPage(1);
          }}
          className="min-w-[160px] flex-1 px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
        >
          <option value="">Tất cả độ khẩn</option>
          <option value="THUONG">Thường</option>
          <option value="KHAN">Khẩn</option>
          <option value="THUONG_KHAN">Thượng khẩn</option>
          <option value="HOA_TOC">Hỏa tốc</option>
        </select>
        <select
          value={confidentiality}
          onChange={(e) => {
            setConfidentiality(e.target.value);
            setPage(1);
          }}
          className="min-w-[155px] flex-1 px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
        >
          <option value="">Tất cả độ mật</option>
          <option value="THUONG">Thường</option>
          <option value="MAT">Mật</option>
          <option value="TOI_MAT">Tối mật</option>
          <option value="TUYET_MAT">Tuyệt mật</option>
        </select>
        <input
          type="date"
          title="Từ ngày"
          value={fromDate}
          onChange={(e) => {
            setFromDate(e.target.value);
            setPage(1);
          }}
          className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
        />
        <input
          type="date"
          title="Đến ngày"
          value={toDate}
          onChange={(e) => {
            setToDate(e.target.value);
            setPage(1);
          }}
          className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
        />
        {(searchQuery || status || urgency || confidentiality || fromDate || toDate) && (
          <button
            onClick={() => {
              onClearSearch?.();
              setStatus('');
              setUrgency('');
              setConfidentiality('');
              setFromDate('');
              setToDate('');
              setPage(1);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Đặt lại
          </button>
        )}
      </div>

      {/* Table */}
      <div className="bg-white rounded-xl border border-slate-200/80 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50/80 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="py-3 px-4 font-semibold">Số hiệu / Số đến</th>
                <th className="py-3 px-4 font-semibold">Trích yếu nội dung</th>
                <th className="py-3 px-4 font-semibold">Cơ quan / Đơn vị</th>
                <th className="py-3 px-4 font-semibold">Độ khẩn & Mật</th>
                <th className="py-3 px-4 font-semibold">Trạng thái</th>
                <th className="py-3 px-4 font-semibold text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-500">
                    Đang tải danh sách công văn...
                  </td>
                </tr>
              ) : docs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-500">
                    Không có công văn phù hợp trong phạm vi truy cập của bạn.
                  </td>
                </tr>
              ) : (
                docs.map((doc) => (
                  <tr key={doc.DocumentId} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <div className="font-bold text-blue-700">
                        {doc.DocumentNumber || doc.IncomingNumber || `#${doc.DocumentId}`}
                      </div>
                      {doc.IncomingNumber && doc.DocumentNumber && (
                        <div className="text-[11px] text-slate-400">{doc.IncomingNumber}</div>
                      )}
                    </td>
                    <td className="py-3.5 px-4 max-w-md">
                      <button
                        onClick={() => onOpenDoc(doc.DocumentId)}
                        className="font-semibold text-slate-900 hover:text-blue-700 text-left line-clamp-2"
                      >
                        {doc.Title}
                      </button>
                      <div className="text-[11px] text-slate-400 mt-0.5 flex items-center gap-3">
                        <span>{doc.DocumentType}</span>
                        {doc.AttachmentCount > 0 && (
                          <span className="inline-flex items-center gap-1 text-slate-600">
                            <Paperclip className="w-3 h-3" /> {doc.AttachmentCount} tệp
                          </span>
                        )}
                        {doc.SignatureCount > 0 && <span className="text-emerald-600 font-medium">Đã ký số</span>}
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="font-medium text-slate-800">{doc.IssuingOrg || '—'}</div>
                      <div className="text-[11px] text-slate-400">{doc.AssignedUnitName || doc.DepartmentName || '—'}</div>
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap space-x-1">
                      <UrgencyBadge urgency={doc.Urgency} />
                      <ConfidentialityBadge level={doc.Confidentiality} />
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <DocStatusBadge status={doc.Status} />
                    </td>
                    <td className="py-3.5 px-4 text-right whitespace-nowrap space-x-1">
                      <button
                        onClick={() => onOpenDoc(doc.DocumentId)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 text-slate-700 hover:bg-slate-100 font-medium"
                      >
                        <Eye className="w-3.5 h-3.5" /> Chi tiết
                      </button>
                      {['ADMIN', 'VAN_THU'].includes(user?.roleCode) && !doc.VersionLock && (
                        <button
                          onClick={() => handleSoftDelete(doc.DocumentId)}
                          className="p-1.5 rounded-md border border-slate-200 text-rose-600 hover:bg-rose-50"
                          title="Chuyển thùng rác"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="px-4 py-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
          <span>Tổng cộng: {total} văn bản</span>
          <div className="flex items-center gap-1.5">
            <button
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
              className="px-2.5 py-1 rounded border border-slate-200 disabled:opacity-40 hover:bg-slate-50"
            >
              Trước
            </button>
            <span className="px-2">Trang {page}</span>
            <button
              disabled={page * 15 >= total}
              onClick={() => setPage((p) => p + 1)}
              className="px-2.5 py-1 rounded border border-slate-200 disabled:opacity-40 hover:bg-slate-50"
            >
              Sau
            </button>
          </div>
        </div>
      </div>

      <DocumentFormModal
        open={formOpen}
        direction={direction}
        initialDoc={editingDoc}
        departments={departments}
        onClose={() => setFormOpen(false)}
        onSaved={load}
      />
    </div>
  );
}
