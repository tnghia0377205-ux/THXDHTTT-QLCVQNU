import React, { useEffect, useState } from 'react';
import { Plus, Download, Paperclip, Trash2, Eye, RotateCcw, ArrowRight, Building2 } from 'lucide-react';
import { apiFetch, downloadSecureFile } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { ConfidentialityBadge, DOC_STATUS_LABELS, DocStatusBadge, UrgencyBadge } from '../components/StatusBadge';
import DocumentFormModal from '../components/DocumentFormModal';

const INCOMING_PIPELINE = [
  { code: 'CHO_TIEP_NHAN', title: 'Tiếp nhận', actor: 'Văn thư' },
  { code: 'DA_TIEP_NHAN', title: 'Vào sổ đến', actor: 'Văn thư' },
  { code: 'CHO_PHAN_CONG', title: 'Trình Lãnh đạo', actor: 'Văn thư → LĐ' },
  { code: 'DANG_XU_LY', title: 'Đang xử lý', actor: 'Chuyên viên' },
  { code: 'CHO_XAC_NHAN', title: 'Duyệt kết quả', actor: 'Lãnh đạo' },
  { code: 'DA_HOAN_THANH', title: 'Hoàn thành', actor: 'Lãnh đạo' },
  { code: 'LUU_TRU', title: 'Lưu trữ', actor: 'Văn thư' },
];

const OUTGOING_PIPELINE = [
  { code: 'DU_THAO', title: 'Soạn dự thảo', actor: 'Chuyên viên' },
  { code: 'CHO_PHE_DUYET', title: 'Chờ phê duyệt', actor: 'Lãnh đạo' },
  { code: 'DA_PHE_DUYET', title: 'Đã phê duyệt', actor: 'Lãnh đạo' },
  { code: 'DA_KY', title: 'Đã ký số', actor: 'Lãnh đạo' },
  { code: 'DA_PHAT_HANH', title: 'Cấp số & Phát hành', actor: 'Văn thư' },
  { code: 'LUU_TRU', title: 'Lưu trữ', actor: 'Văn thư' },
];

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
  const [flowSummary, setFlowSummary] = useState({ statusCounts: {}, centralHub: null });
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

  useEffect(() => {
    setStatus('');
    setUrgency('');
    setConfidentiality('');
    setFromDate('');
    setToDate('');
  }, [direction]);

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

      const [res, deptRes, flowRes] = await Promise.all([
        apiFetch(`/documents?${qs.toString()}`),
        apiFetch('/departments'),
        apiFetch(`/documents/flow-summary?direction=${direction}`),
      ]);
      setDocs(res.documents || []);
      setTotal(res.total || 0);
      setDepartments(deptRes.departments || []);
      setFlowSummary(flowRes || { statusCounts: {}, centralHub: null });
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

  const canCreate = direction === 'INCOMING' ? user?.roleCode === 'VAN_THU' : ['CHUYEN_VIEN', 'VAN_THU'].includes(user?.roleCode);
  const statuses = direction === 'INCOMING' ? INCOMING_STATUSES : OUTGOING_STATUSES;
  const pipeline = direction === 'INCOMING' ? INCOMING_PIPELINE : OUTGOING_PIPELINE;
  const counts = flowSummary.statusCounts || {};

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            {direction === 'INCOMING' ? 'Luồng xử lý Văn bản đến' : 'Luồng xử lý Văn bản đi'}
          </h1>
          <p className="text-sm text-slate-500 mt-0.5 flex items-center gap-1.5 flex-wrap">
            <span>
              {direction === 'INCOMING'
                ? 'Văn thư tiếp nhận → Vào sổ đến → Lãnh đạo phân công → Chuyên viên xử lý → Duyệt kết quả → Lưu trữ'
                : 'Chuyên viên soạn dự thảo → Lãnh đạo phê duyệt & ký số → Văn thư cấp số & phát hành → Lưu trữ'}
            </span>
            {flowSummary.centralHub && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 border border-blue-200 text-xs font-medium">
                <Building2 className="w-3 h-3" /> Đầu mối: {flowSummary.centralHub.Name}
              </span>
            )}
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

      {/* Interactive Workflow Pipeline */}
      <div className="bg-white p-4 rounded-xl border border-slate-200/80 shadow-xs space-y-2.5">
        <div className="flex items-center justify-between text-xs">
          <span className="font-bold text-slate-700 uppercase tracking-wider">
            Sơ đồ luồng {direction === 'INCOMING' ? 'văn bản đến' : 'văn bản đi'} (chọn từng bước để lọc nhanh)
          </span>
          {(direction === 'INCOMING' ? counts.YEU_CAU_XU_LY_LAI : counts.YEU_CAU_CHINH_SUA || counts.THU_HOI) ? (
            <div className="flex items-center gap-2">
              {direction === 'INCOMING' && counts.YEU_CAU_XU_LY_LAI > 0 && (
                <button
                  onClick={() => setStatus(status === 'YEU_CAU_XU_LY_LAI' ? '' : 'YEU_CAU_XU_LY_LAI')}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
                    status === 'YEU_CAU_XU_LY_LAI'
                      ? 'bg-rose-600 text-white border-rose-600'
                      : 'bg-rose-50 text-rose-700 border-rose-200'
                  }`}
                >
                  Yêu cầu xử lý lại ({counts.YEU_CAU_XU_LY_LAI})
                </button>
              )}
              {direction === 'OUTGOING' && counts.YEU_CAU_CHINH_SUA > 0 && (
                <button
                  onClick={() => setStatus(status === 'YEU_CAU_CHINH_SUA' ? '' : 'YEU_CAU_CHINH_SUA')}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
                    status === 'YEU_CAU_CHINH_SUA'
                      ? 'bg-rose-600 text-white border-rose-600'
                      : 'bg-rose-50 text-rose-700 border-rose-200'
                  }`}
                >
                  Yêu cầu chỉnh sửa ({counts.YEU_CAU_CHINH_SUA})
                </button>
              )}
              {direction === 'OUTGOING' && counts.THU_HOI > 0 && (
                <button
                  onClick={() => setStatus(status === 'THU_HOI' ? '' : 'THU_HOI')}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
                    status === 'THU_HOI' ? 'bg-rose-600 text-white border-rose-600' : 'bg-rose-50 text-rose-700 border-rose-200'
                  }`}
                >
                  Đã thu hồi ({counts.THU_HOI})
                </button>
              )}
            </div>
          ) : null}
        </div>
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {pipeline.map((step, idx) => {
            const active = status === step.code;
            const cnt = counts[step.code] || 0;
            return (
              <React.Fragment key={step.code}>
                <button
                  onClick={() => {
                    setStatus(active ? '' : step.code);
                    setPage(1);
                  }}
                  className={`min-w-[130px] flex-1 text-left p-2.5 rounded-lg border transition-all ${
                    active
                      ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                      : 'bg-slate-50/70 border-slate-200 hover:border-blue-300 hover:bg-blue-50/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className={`text-[11px] font-bold ${active ? 'text-blue-100' : 'text-slate-400'}`}>
                      Bước {idx + 1}
                    </span>
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-[11px] font-bold tabular-nums ${
                        active ? 'bg-white text-blue-700' : 'bg-white text-slate-800 border border-slate-200'
                      }`}
                    >
                      {cnt}
                    </span>
                  </div>
                  <div className={`text-xs font-bold mt-1 truncate ${active ? 'text-white' : 'text-slate-900'}`}>
                    {step.title}
                  </div>
                  <div className={`text-[11px] truncate ${active ? 'text-blue-100' : 'text-slate-500'}`}>
                    {step.actor}
                  </div>
                </button>
                {idx < pipeline.length - 1 && <ArrowRight className="w-3.5 h-3.5 text-slate-300 shrink-0" />}
              </React.Fragment>
            );
          })}
        </div>
      </div>

      {/* Filters */}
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
                <th className="py-3 px-4 font-semibold">
                  {direction === 'INCOMING' ? 'Số đến / Số hiệu gốc' : 'Số hiệu văn bản'}
                </th>
                <th className="py-3 px-4 font-semibold">Trích yếu nội dung</th>
                <th className="py-3 px-4 font-semibold">
                  {direction === 'INCOMING' ? 'Cơ quan gửi → Đơn vị xử lý' : 'Đơn vị soạn thảo → Người ký'}
                </th>
                <th className="py-3 px-4 font-semibold">Độ khẩn & Mật</th>
                <th className="py-3 px-4 font-semibold">Trạng thái luồng</th>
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
                        {direction === 'INCOMING'
                          ? doc.IncomingNumber || doc.DocumentNumber || `#${doc.DocumentId}`
                          : doc.DocumentNumber || `Dự thảo #${doc.DocumentId}`}
                      </div>
                      {direction === 'INCOMING' && doc.DocumentNumber && (
                        <div className="text-[11px] text-slate-400">{doc.DocumentNumber}</div>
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
                      {direction === 'INCOMING' ? (
                        <>
                          <div className="font-medium text-slate-800">{doc.IssuingOrg || '—'}</div>
                          <div className="text-[11px] text-slate-500">
                            → {doc.AssignedUnitName || doc.DepartmentName || 'Phòng Hành chính - Tổng hợp'}
                          </div>
                        </>
                      ) : (
                        <>
                          <div className="font-medium text-slate-800">{doc.DepartmentName || 'Phòng Hành chính - Tổng hợp'}</div>
                          <div className="text-[11px] text-slate-500">
                            Người ký: {doc.SignerName || 'Chờ ký số'}
                          </div>
                        </>
                      )}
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
