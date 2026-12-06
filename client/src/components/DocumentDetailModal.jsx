import React, { useEffect, useState } from 'react';
import {
  X,
  Paperclip,
  Upload,
  Download,
  Trash2,
  ShieldCheck,
  History,
  UserPlus,
  Send,
  FileSignature,
  Archive,
  CheckCircle2,
  Edit3,
  RotateCcw,
  RefreshCw,
} from 'lucide-react';
import { apiFetch, downloadSecureFile } from '../api/client';
import { useAuth } from '../context/AuthContext';
import {
  ConfidentialityBadge,
  DOC_STATUS_LABELS,
  DocStatusBadge,
  ROLE_LABELS,
  TaskStatusBadge,
  UrgencyBadge,
} from './StatusBadge';

const INCOMING_NEXT = {
  CHO_TIEP_NHAN: [{ to: 'DA_TIEP_NHAN', label: 'Xác nhận tiếp nhận', roles: ['VAN_THU'] }],
  DA_TIEP_NHAN: [{ to: 'CHO_PHAN_CONG', label: 'Chuyển Lãnh đạo chỉ đạo', roles: ['VAN_THU'] }],
  CHO_PHAN_CONG: [{ to: 'DANG_XU_LY', label: 'Tiếp nhận chỉ đạo & Xử lý', roles: ['LANH_DAO'] }],
  DANG_XU_LY: [{ to: 'CHO_XAC_NHAN', label: 'Trình xác nhận kết quả', roles: ['CHUYEN_VIEN', 'LANH_DAO'] }],
  CHO_XAC_NHAN: [
    { to: 'DA_HOAN_THANH', label: 'Xác nhận hoàn thành', roles: ['LANH_DAO'] },
    { to: 'YEU_CAU_XU_LY_LAI', label: 'Yêu cầu xử lý lại', roles: ['LANH_DAO'] },
  ],
  YEU_CAU_XU_LY_LAI: [{ to: 'CHO_XAC_NHAN', label: 'Gửi lại kết quả', roles: ['CHUYEN_VIEN'] }],
  DA_HOAN_THANH: [{ to: 'LUU_TRU', label: 'Chuyển lưu trữ hồ sơ', roles: ['VAN_THU'] }],
};

const OUTGOING_NEXT = {
  DU_THAO: [{ to: 'CHO_PHE_DUYET', label: 'Trình Lãnh đạo duyệt', roles: ['CHUYEN_VIEN', 'VAN_THU'] }],
  CHO_PHE_DUYET: [
    { to: 'DA_PHE_DUYET', label: 'Phê duyệt dự thảo', roles: ['LANH_DAO'] },
    { to: 'YEU_CAU_CHINH_SUA', label: 'Yêu cầu chỉnh sửa', roles: ['LANH_DAO'] },
  ],
  YEU_CAU_CHINH_SUA: [{ to: 'CHO_PHE_DUYET', label: 'Trình duyệt lại', roles: ['CHUYEN_VIEN', 'VAN_THU'] }],
  DA_PHE_DUYET: [{ to: 'DA_KY', label: 'Ký số RSA-SHA256', roles: ['LANH_DAO'] }],
  CHO_KY_SO: [
    { to: 'DA_KY', label: 'Ký số RSA-SHA256', roles: ['LANH_DAO'] },
    { to: 'YEU_CAU_CHINH_SUA', label: 'Yêu cầu chỉnh sửa', roles: ['LANH_DAO'] },
  ],
  DA_KY: [{ to: 'DA_PHAT_HANH', label: 'Cấp số & Phát hành', roles: ['VAN_THU'] }],
  CHO_PHAT_HANH: [{ to: 'DA_PHAT_HANH', label: 'Cấp số & Phát hành', roles: ['VAN_THU'] }],
  DA_PHAT_HANH: [
    { to: 'LUU_TRU', label: 'Lưu trữ bản chính', roles: ['VAN_THU'] },
    { to: 'THU_HOI', label: 'Thu hồi / Đính chính', roles: ['VAN_THU', 'LANH_DAO'] },
  ],
  THU_HOI: [{ to: 'LUU_TRU', label: 'Lưu trữ hồ sơ thu hồi', roles: ['VAN_THU'] }],
};

export default function DocumentDetailModal({ docId, onClose, onUpdated, onEdit }) {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [staff, setStaff] = useState([]);
  const [sigVerifications, setSigVerifications] = useState([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');

  const [transitionNote, setTransitionNote] = useState('');
  const [officialNum, setOfficialNum] = useState('');
  const [archiveBox, setArchiveBox] = useState('');

  const [showAssign, setShowAssign] = useState(false);
  const [assigneeId, setAssigneeId] = useState('');
  const [roleInTask, setRoleInTask] = useState('CHU_TRI');
  const [instruction, setInstruction] = useState('');
  const [dueDate, setDueDate] = useState('');

  async function load() {
    if (!docId) return;
    setLoading(true);
    setErr('');
    setSigVerifications([]);
    try {
      const [detail, dir] = await Promise.all([apiFetch(`/documents/${docId}`), apiFetch('/users/directory')]);
      setData(detail);
      setStaff(dir.users || []);
    } catch (ex) {
      setErr(ex.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, [docId]);

  if (!docId) return null;

  async function handleTransition(toStatus) {
    setErr('');
    setMsg('');
    try {
      const res = await apiFetch(`/documents/${docId}/transition`, {
        method: 'POST',
        body: JSON.stringify({
          toStatus,
          expectedStatus: data?.document?.Status,
          note: transitionNote || undefined,
          officialDocumentNumber: officialNum || undefined,
          archiveBoxCode: archiveBox || undefined,
        }),
      });
      setMsg(res.message);
      setTransitionNote('');
      await load();
      onUpdated();
    } catch (ex) {
      setErr(ex.message);
    }
  }

  async function verifySignatures() {
    try {
      const res = await apiFetch(`/documents/${docId}/verify-signatures`);
      setSigVerifications(res.verifications || []);
    } catch (ex) {
      setErr(ex.message);
    }
  }

  async function createRevision() {
    try {
      const res = await apiFetch(`/documents/${docId}/create-revision`, { method: 'POST' });
      setMsg(res.message);
      onUpdated();
    } catch (ex) {
      setErr(ex.message);
    }
  }

  async function resendDispatch() {
    try {
      const res = await apiFetch(`/documents/${docId}/resend-dispatch`, { method: 'POST' });
      setMsg(res.message);
    } catch (ex) {
      setErr(ex.message);
    }
  }

  async function handleUpload(e) {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const fd = new FormData();
    for (const f of files) fd.append('files', f);
    setErr('');
    setMsg('');
    try {
      const res = await apiFetch(`/documents/${docId}/attachments`, { method: 'POST', body: fd });
      setMsg(res.message);
      await load();
      onUpdated();
    } catch (ex) {
      setErr(ex.message);
    }
  }

  async function handleDeleteAtt(attId) {
    if (!window.confirm('Xác nhận xóa tệp đính kèm này?')) return;
    try {
      await apiFetch(`/documents/${docId}/attachments/${attId}`, { method: 'DELETE' });
      await load();
      onUpdated();
    } catch (ex) {
      setErr(ex.message);
    }
  }

  async function handleAssign(e) {
    e.preventDefault();
    setErr('');
    setMsg('');
    try {
      const res = await apiFetch('/tasks/assign', {
        method: 'POST',
        body: JSON.stringify({
          documentId: docId,
          assignees: [{ userId: Number(assigneeId), roleInTask }],
          instruction,
          priority: data?.document?.Urgency === 'HOA_TOC' ? 'KHAN' : 'BINH_THUONG',
          dueDate: dueDate || null,
        }),
      });
      setMsg(res.message);
      setShowAssign(false);
      setInstruction('');
      await load();
      onUpdated();
    } catch (ex) {
      setErr(ex.message);
    }
  }

  async function confirmReceipt() {
    try {
      const res = await apiFetch(`/documents/${docId}/confirm-receipt`, { method: 'POST' });
      setMsg(res.message);
      await load();
    } catch (ex) {
      setErr(ex.message);
    }
  }

  const doc = data?.document;
  const actionsMap = doc?.Direction === 'INCOMING' ? INCOMING_NEXT : OUTGOING_NEXT;
  const hasDelegatedApprove = (user?.permissions || []).includes('DOC_APPROVE_SIGN');
  const availableTransitions = (actionsMap[doc?.Status] || []).filter(
    (a) => a.roles.includes(user?.roleCode) || (hasDelegatedApprove && a.roles.includes('LANH_DAO'))
  );
  const canAssign = user?.roleCode === 'LANH_DAO' || (user?.permissions || []).includes('DOC_ASSIGN');

  const flowSteps =
    doc?.Direction === 'INCOMING'
      ? [
          { code: 'CHO_TIEP_NHAN', label: 'Tiếp nhận' },
          { code: 'DA_TIEP_NHAN', label: 'Vào sổ đến' },
          { code: 'CHO_PHAN_CONG', label: 'Trình Lãnh đạo' },
          { code: 'DANG_XU_LY', label: 'Xử lý' },
          { code: 'CHO_XAC_NHAN', label: 'Duyệt kết quả' },
          { code: 'DA_HOAN_THANH', label: 'Hoàn thành' },
          { code: 'LUU_TRU', label: 'Lưu trữ' },
        ]
      : [
          { code: 'DU_THAO', label: 'Dự thảo' },
          { code: 'CHO_PHE_DUYET', label: 'Chờ duyệt' },
          { code: 'DA_PHE_DUYET', label: 'Đã duyệt' },
          { code: 'DA_KY', label: 'Đã ký số' },
          { code: 'DA_PHAT_HANH', label: 'Phát hành' },
          { code: 'LUU_TRU', label: 'Lưu trữ' },
        ];
  const currentStepIdx = flowSteps.findIndex((s) => s.code === doc?.Status);

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-4xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-bold text-blue-600 uppercase">
                {doc?.Direction === 'INCOMING' ? 'Văn bản đến' : 'Văn bản đi'} #{docId}
              </span>
              {doc && <DocStatusBadge status={doc.Status} />}
              {doc && <UrgencyBadge urgency={doc.Urgency} />}
              {doc && <ConfidentialityBadge level={doc.Confidentiality} />}
              {doc?.ApprovalLevelRequired > 1 && (
                <span className="px-2 py-0.5 text-[11px] rounded bg-indigo-50 text-indigo-700 border border-indigo-200">
                  Duyệt cấp {doc.CurrentApprovalLevel || 0}/{doc.ApprovalLevelRequired}
                </span>
              )}
            </div>
            <h3 className="text-base font-bold text-slate-900 mt-1 truncate">{doc?.Title || 'Đang tải...'}</h3>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {doc && onEdit && !doc.VersionLock && !['DA_KY', 'DA_PHAT_HANH', 'LUU_TRU', 'THU_HOI'].includes(doc.Status) && (
              <button
                onClick={() => {
                  onClose();
                  onEdit(doc);
                }}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 hover:bg-slate-50"
              >
                <Edit3 className="w-3.5 h-3.5" /> Chỉnh sửa
              </button>
            )}
            {doc && doc.Direction === 'OUTGOING' && (doc.VersionLock || doc.Status === 'THU_HOI') && (
              <button
                onClick={createRevision}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg border border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Tạo bản đính chính mới
              </button>
            )}
            <button onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100">
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="p-6 overflow-y-auto space-y-6">
          {err && <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700">{err}</div>}
          {msg && <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-700">{msg}</div>}

          {loading ? (
            <div className="py-12 text-center text-sm text-slate-500">Đang tải hồ sơ công văn...</div>
          ) : (
            doc && (
              <>
                {/* Visual Flow Stepper */}
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80">
                  <div className="text-[11px] font-bold text-slate-500 uppercase mb-2">
                    Tiến trình luồng {doc.Direction === 'INCOMING' ? 'Văn bản đến' : 'Văn bản đi'}
                  </div>
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                    {flowSteps.map((st, idx) => {
                      const passed = currentStepIdx >= 0 && idx < currentStepIdx;
                      const current = st.code === doc.Status;
                      return (
                        <div
                          key={st.code}
                          className={`flex-1 min-w-[92px] px-2.5 py-1.5 rounded-lg border text-center text-[11px] font-semibold ${
                            current
                              ? 'bg-blue-600 text-white border-blue-600'
                              : passed
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-white text-slate-400 border-slate-200'
                          }`}
                        >
                          {idx + 1}. {st.label}
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 p-4 rounded-xl bg-slate-50 border border-slate-200/80 text-xs">
                  <div>
                    <div className="text-slate-400">Số hiệu / Số đến</div>
                    <div className="font-semibold text-slate-900 mt-0.5">
                      {doc.DocumentNumber || 'Chưa cấp'} {doc.IncomingNumber ? `(${doc.IncomingNumber})` : ''}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400">Cơ quan ban hành</div>
                    <div className="font-semibold text-slate-900 mt-0.5">{doc.IssuingOrg || '—'}</div>
                  </div>
                  <div>
                    <div className="text-slate-400">Người ký / Lĩnh vực</div>
                    <div className="font-semibold text-slate-900 mt-0.5">
                      {doc.SignerName || '—'} {doc.CategoryField ? `· ${doc.CategoryField}` : ''}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400">Đơn vị / Hạn xử lý</div>
                    <div className="font-semibold text-slate-900 mt-0.5">
                      {doc.AssignedUnitName || doc.DepartmentName || '—'}
                      {doc.DueDate ? ` · ${doc.DueDate.slice(0, 10)}` : ''}
                    </div>
                  </div>
                </div>

                {doc.ContentSummary && (
                  <div>
                    <div className="text-xs font-semibold text-slate-700 mb-1">Nội dung / Tóm tắt</div>
                    <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">{doc.ContentSummary}</p>
                  </div>
                )}

                {availableTransitions.length > 0 && (
                  <div className="p-4 rounded-xl border border-blue-200 bg-blue-50/40 space-y-3">
                    <div className="text-xs font-bold text-slate-900">Xử lý quy trình bước tiếp theo</div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <input
                        type="text"
                        placeholder="Ý kiến chỉ đạo / lý do (bắt buộc nếu trả lại/thu hồi)..."
                        value={transitionNote}
                        onChange={(e) => setTransitionNote(e.target.value)}
                        className="sm:col-span-2 px-3 py-1.5 text-sm bg-white border border-slate-200 rounded-lg"
                      />
                      {availableTransitions.some((t) => t.to === 'DA_PHAT_HANH') && (
                        <input
                          type="text"
                          placeholder="Số hiệu chính thức (tự cấp nếu trống)..."
                          value={officialNum}
                          onChange={(e) => setOfficialNum(e.target.value)}
                          className="px-3 py-1.5 text-sm bg-white border border-slate-200 rounded-lg"
                        />
                      )}
                      {availableTransitions.some((t) => t.to === 'LUU_TRU') && (
                        <input
                          type="text"
                          placeholder="Mã hộp lưu trữ (VD: HOP-2026-01)"
                          value={archiveBox}
                          onChange={(e) => setArchiveBox(e.target.value)}
                          className="px-3 py-1.5 text-sm bg-white border border-slate-200 rounded-lg"
                        />
                      )}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {availableTransitions.map((t) => (
                        <button
                          key={t.to}
                          onClick={() => handleTransition(t.to)}
                          className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg text-white ${
                            t.to.includes('YEU_CAU') || t.to === 'THU_HOI'
                              ? 'bg-rose-600 hover:bg-rose-700'
                              : t.to === 'DA_KY'
                              ? 'bg-indigo-600 hover:bg-indigo-700'
                              : 'bg-blue-600 hover:bg-blue-700'
                          }`}
                        >
                          {t.to === 'DA_KY' ? (
                            <FileSignature className="w-3.5 h-3.5" />
                          ) : t.to === 'LUU_TRU' ? (
                            <Archive className="w-3.5 h-3.5" />
                          ) : (
                            <Send className="w-3.5 h-3.5" />
                          )}
                          {t.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Digital Signatures + Verification */}
                {data.signatures?.length > 0 && (
                  <div className="p-4 rounded-xl border border-emerald-200 bg-emerald-50/50 space-y-2">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2 text-xs font-bold text-emerald-800">
                        <ShieldCheck className="w-4 h-4" /> Chứng thư ký số xác thực ({data.signatures.length})
                      </div>
                      <button
                        onClick={verifySignatures}
                        className="px-2.5 py-1 text-xs font-semibold rounded-md bg-white border border-emerald-300 text-emerald-800 hover:bg-emerald-100"
                      >
                        Kiểm chứng chữ ký số
                      </button>
                    </div>
                    {data.signatures.map((s) => (
                      <div key={s.SignatureId} className="text-xs text-emerald-900">
                        Người ký: <strong>{s.SignerName}</strong> · Thuật toán: {s.Algorithm || 'RSA-SHA256'} · Serial:{' '}
                        <code className="bg-white/70 px-1.5 py-0.5 rounded">{s.CertificateSerial}</code> ·{' '}
                        {new Date(s.SignedAt).toLocaleString('vi-VN')}
                      </div>
                    ))}
                    {sigVerifications.map((v) => (
                      <div
                        key={v.signatureId}
                        className={`p-2 rounded text-xs font-medium ${
                          v.valid ? 'bg-emerald-100 text-emerald-900' : 'bg-rose-100 text-rose-900'
                        }`}
                      >
                        {v.certificateSerial}: {v.reason}
                      </div>
                    ))}
                  </div>
                )}

                {/* Attachments */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                      <Paperclip className="w-4 h-4 text-slate-500" /> Tệp đính kèm ({data.attachments?.length || 0})
                    </h4>
                    {!doc.VersionLock && (
                      <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 bg-white hover:bg-slate-50 cursor-pointer">
                        <Upload className="w-3.5 h-3.5 text-blue-600" /> Tải lên tệp (Quét chữ ký tệp & SHA-256)
                        <input type="file" multiple className="hidden" onChange={handleUpload} />
                      </label>
                    )}
                  </div>
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                    {data.attachments?.length === 0 ? (
                      <div className="p-4 text-xs text-slate-500 text-center">Chưa có tệp đính kèm.</div>
                    ) : (
                      data.attachments.map((att) => (
                        <div key={att.AttachmentId} className="p-3 bg-white flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-slate-900 truncate">
                              {att.OriginalName}
                              {att.IsOfficialSigned && (
                                <span className="ml-2 px-1.5 py-0.5 text-[10px] rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                                  Bản đã ký số
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-400">
                              {(att.SizeBytes / 1024).toFixed(1)} KB · SHA-256: {att.Sha256Hash.slice(0, 12)}... ·{' '}
                              {att.UploadedByName}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              onClick={() =>
                                downloadSecureFile(`/documents/${docId}/attachments/${att.AttachmentId}/download`, att.OriginalName)
                              }
                              className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"
                              title="Tải xuống an toàn"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </button>
                            {!att.IsOfficialSigned && !doc.VersionLock && (
                              <button
                                onClick={() => handleDeleteAtt(att.AttachmentId)}
                                className="p-1.5 rounded-lg border border-slate-200 text-rose-600 hover:bg-rose-50"
                                title="Xóa tệp"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                {/* Tasks / Assignment */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h4 className="text-sm font-bold text-slate-900">Phân công & Tiến độ xử lý ({data.tasks?.length || 0})</h4>
                    {canAssign && (
                      <button
                        onClick={() => setShowAssign((v) => !v)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-900 text-white hover:bg-slate-800"
                      >
                        <UserPlus className="w-3.5 h-3.5" /> Phân công xử lý
                      </button>
                    )}
                  </div>

                  {showAssign && (
                    <form onSubmit={handleAssign} className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <select
                          required
                          value={assigneeId}
                          onChange={(e) => setAssigneeId(e.target.value)}
                          className="px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                        >
                          <option value="">-- Chọn cán bộ xử lý --</option>
                          {staff.map((s) => (
                            <option key={s.UserId} value={s.UserId}>
                              {s.FullName} ({s.DepartmentName || s.RoleCode})
                            </option>
                          ))}
                        </select>
                        <select
                          value={roleInTask}
                          onChange={(e) => setRoleInTask(e.target.value)}
                          className="px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                        >
                          <option value="CHU_TRI">Chủ trì chính</option>
                          <option value="PHOI_HOP">Phối hợp</option>
                        </select>
                        <input
                          type="date"
                          value={dueDate}
                          onChange={(e) => setDueDate(e.target.value)}
                          className="px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                        />
                      </div>
                      <input
                        type="text"
                        required
                        placeholder="Nội dung chỉ đạo cụ thể..."
                        value={instruction}
                        onChange={(e) => setInstruction(e.target.value)}
                        className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                      />
                      <div className="flex justify-end gap-2">
                        <button type="button" onClick={() => setShowAssign(false)} className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 bg-white">
                          Đóng
                        </button>
                        <button type="submit" className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-blue-600 text-white">
                          Giao nhiệm vụ
                        </button>
                      </div>
                    </form>
                  )}

                  <div className="space-y-2">
                    {data.tasks?.map((t) => (
                      <div key={t.TaskId} className="p-3 rounded-xl border border-slate-200 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-900">
                            {t.AssignedToName} · <span className="text-blue-600">{t.RoleInTask === 'CHU_TRI' ? 'Chủ trì' : 'Phối hợp'}</span>
                          </div>
                          <div className="text-xs text-slate-600 mt-0.5">{t.Instruction}</div>
                          {t.ResultReport && <div className="text-xs text-emerald-700 mt-1">Báo cáo KQ: {t.ResultReport}</div>}
                        </div>
                        <div className="text-right shrink-0 space-y-1">
                          <TaskStatusBadge status={t.Status} />
                          <div className="text-[11px] text-slate-500">Tiến độ: {t.ProgressPercent}%</div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Recipients for Outgoing */}
                {data.recipients?.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <h4 className="text-sm font-bold text-slate-900">Nơi nhận & Xác nhận tiếp nhận</h4>
                      <div className="flex gap-2">
                        {doc.Status === 'DA_PHAT_HANH' && user?.roleCode === 'VAN_THU' && (
                          <button
                            onClick={resendDispatch}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 hover:bg-slate-50"
                          >
                            <RefreshCw className="w-3.5 h-3.5" /> Gửi lại văn bản
                          </button>
                        )}
                        {doc.Status === 'DA_PHAT_HANH' && (
                          <button
                            onClick={confirmReceipt}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" /> Xác nhận đơn vị đã nhận
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {data.recipients.map((r) => {
                        const recStatus =
                          r.DeliveryStatus === 'DA_TIEP_NHAN'
                            ? 'Đã tiếp nhận'
                            : r.DeliveryStatus === 'DA_GUI'
                            ? 'Đã gửi'
                            : 'Chờ phát hành';
                        return (
                          <span
                            key={r.RecipientId}
                            className={`px-2.5 py-1 text-xs rounded-lg border ${
                              r.DeliveryStatus === 'DA_TIEP_NHAN'
                                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                : 'bg-slate-50 border-slate-200 text-slate-700'
                            }`}
                          >
                            {r.DepartmentName || r.ExternalOrgName} · {recStatus}
                          </span>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Status & Version History */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                      <History className="w-3.5 h-3.5" /> Lịch sử luân chuyển trạng thái
                    </h4>
                    <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                      {data.history?.map((h) => (
                        <div key={h.HistoryId} className="p-2.5 rounded-lg bg-slate-50 border border-slate-200/80 text-xs">
                          <div className="font-semibold text-slate-900">
                            {h.FromStatus ? `${DOC_STATUS_LABELS[h.FromStatus] || h.FromStatus} → ` : ''}
                            <span className="text-blue-700">{DOC_STATUS_LABELS[h.ToStatus] || h.ToStatus}</span>
                          </div>
                          <div className="text-slate-600 mt-0.5">{h.Note}</div>
                          <div className="text-[11px] text-slate-400 mt-0.5">
                            {h.ChangedByName} ({ROLE_LABELS[h.ChangedByRole] || h.ChangedByRole}) · {new Date(h.ChangedAt).toLocaleString('vi-VN')}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div>
                    <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">Phiên bản văn bản</h4>
                    <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                      {data.versions?.map((v) => (
                        <div key={v.VersionId} className="p-2.5 rounded-lg bg-slate-50 border border-slate-200/80 text-xs">
                          <div className="font-semibold text-slate-900">
                            Phiên bản v{v.VersionNumber} · {v.ChangeNote}
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5">
                            {v.CreatedByName} · {new Date(v.CreatedAt).toLocaleString('vi-VN')}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </>
            )
          )}
        </div>
      </div>
    </div>
  );
}
