import React, { useEffect, useState } from 'react';
import { X, Sparkles, AlertTriangle, Wand2, FilePlus2 } from 'lucide-react';
import { apiFetch } from '../api/client';

export default function DocumentFormModal({ open, direction, initialDoc = null, departments = [], onClose, onSaved }) {
  const isEdit = Boolean(initialDoc);
  const [templates, setTemplates] = useState([]);
  const [form, setForm] = useState({
    direction: direction || 'INCOMING',
    incomingNumber: '',
    documentNumber: '',
    title: '',
    contentSummary: '',
    documentType: 'Công văn',
    categoryField: '',
    issuingOrg: '',
    signerName: '',
    issueDate: new Date().toISOString().slice(0, 10),
    receivedDate: new Date().toISOString().slice(0, 10),
    dueDate: '',
    confidentiality: 'THUONG',
    urgency: 'THUONG',
    approvalLevelRequired: 1,
    departmentId: '',
    assignedUnitId: '',
    recipientDepartmentIds: [],
    changeNote: '',
  });
  const [duplicates, setDuplicates] = useState([]);
  const [aiSuggestion, setAiSuggestion] = useState(null);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!open) return;
    setErr('');
    setDuplicates([]);
    setAiSuggestion(null);
    if ((initialDoc?.Direction || direction) === 'OUTGOING') {
      apiFetch('/documents/templates')
        .then((r) => setTemplates(r.templates || []))
        .catch(() => {});
    }
    if (initialDoc) {
      setForm({
        direction: initialDoc.Direction,
        incomingNumber: initialDoc.IncomingNumber || '',
        documentNumber: initialDoc.DocumentNumber || '',
        title: initialDoc.Title || '',
        contentSummary: initialDoc.ContentSummary || '',
        documentType: initialDoc.DocumentType || 'Công văn',
        categoryField: initialDoc.CategoryField || '',
        issuingOrg: initialDoc.IssuingOrg || '',
        signerName: initialDoc.SignerName || '',
        issueDate: initialDoc.IssueDate ? initialDoc.IssueDate.slice(0, 10) : '',
        receivedDate: initialDoc.ReceivedDate ? initialDoc.ReceivedDate.slice(0, 10) : '',
        dueDate: initialDoc.DueDate ? initialDoc.DueDate.slice(0, 10) : '',
        confidentiality: initialDoc.Confidentiality || 'THUONG',
        urgency: initialDoc.Urgency || 'THUONG',
        approvalLevelRequired: initialDoc.ApprovalLevelRequired || 1,
        departmentId: initialDoc.DepartmentId || '',
        assignedUnitId: initialDoc.AssignedUnitId || '',
        recipientDepartmentIds: [],
        changeNote: '',
      });
    } else {
      setForm({
        direction: direction || 'INCOMING',
        incomingNumber: '',
        documentNumber: '',
        title: '',
        contentSummary: '',
        documentType: 'Công văn',
        categoryField: '',
        issuingOrg: direction === 'OUTGOING' ? 'Trường Đại học Quy Nhơn' : '',
        signerName: '',
        issueDate: new Date().toISOString().slice(0, 10),
        receivedDate: new Date().toISOString().slice(0, 10),
        dueDate: '',
        confidentiality: 'THUONG',
        urgency: 'THUONG',
        approvalLevelRequired: 1,
        departmentId: departments[0]?.DepartmentId || '',
        assignedUnitId: '',
        recipientDepartmentIds: [],
        changeNote: '',
      });
    }
  }, [open, initialDoc, direction, departments]);

  if (!open) return null;

  async function suggestNumber() {
    try {
      const res = await apiFetch(`/documents/suggest-number?direction=${form.direction}`);
      if (form.direction === 'INCOMING') {
        setForm((f) => ({ ...f, incomingNumber: res.suggestedIncomingNumber }));
      } else {
        setForm((f) => ({ ...f, documentNumber: res.suggestedDocumentNumber }));
      }
    } catch {}
  }

  function applyTemplate(tplId) {
    const tpl = templates.find((t) => String(t.TemplateId) === String(tplId));
    if (!tpl) return;
    setForm((f) => ({
      ...f,
      documentType: tpl.DocumentType,
      title: tpl.TitleTemplate,
      contentSummary: tpl.BodyTemplate,
    }));
  }

  async function runAiAndDuplicateCheck() {
    try {
      const res = await apiFetch('/ai/analyze', {
        method: 'POST',
        body: JSON.stringify({
          title: form.title,
          content: form.contentSummary,
          confidentiality: form.confidentiality,
          documentNumber: form.documentNumber,
        }),
      });
      setAiSuggestion(res);
      setDuplicates(res.duplicates || []);
    } catch {}
  }

  function toggleRecipient(deptId) {
    setForm((f) => {
      const exists = f.recipientDepartmentIds.includes(deptId);
      return {
        ...f,
        recipientDepartmentIds: exists
          ? f.recipientDepartmentIds.filter((id) => id !== deptId)
          : [...f.recipientDepartmentIds, deptId],
      };
    });
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setErr('');
    setSaving(true);
    try {
      const payload = {
        ...form,
        approvalLevelRequired: Number(form.approvalLevelRequired || 1),
        departmentId: form.departmentId ? Number(form.departmentId) : null,
        assignedUnitId: form.assignedUnitId ? Number(form.assignedUnitId) : null,
      };
      if (isEdit) {
        await apiFetch(`/documents/${initialDoc.DocumentId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      } else {
        await apiFetch('/documents', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      onSaved();
      onClose();
    } catch (ex) {
      setErr(ex.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-3xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
          <h3 className="text-base font-bold text-slate-900">
            {isEdit
              ? `Chỉnh sửa công văn #${initialDoc.DocumentId}`
              : form.direction === 'INCOMING'
              ? 'Tiếp nhận & Đăng ký Văn bản đến'
              : 'Soạn thảo Dự thảo Văn bản đi'}
          </h3>
          <button onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 max-h-[80vh] overflow-y-auto space-y-4">
          {err && <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700">{err}</div>}

          {!isEdit && form.direction === 'OUTGOING' && templates.length > 0 && (
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <FilePlus2 className="w-4 h-4 text-blue-600" /> Chọn mẫu văn bản hành chính QNU:
              </span>
              <select
                onChange={(e) => applyTemplate(e.target.value)}
                defaultValue=""
                className="px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg"
              >
                <option value="">-- Áp dụng biểu mẫu chuẩn --</option>
                {templates.map((t) => (
                  <option key={t.TemplateId} value={t.TemplateId}>
                    {t.Name} ({t.DocumentType})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {form.direction === 'INCOMING' && (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Số đến (tự động nếu bỏ trống)</label>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={form.incomingNumber}
                    onChange={(e) => setForm({ ...form, incomingNumber: e.target.value })}
                    placeholder="ĐẾN-2026/..."
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                  <button
                    type="button"
                    onClick={suggestNumber}
                    title="Gợi ý số đến"
                    className="px-2.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"
                  >
                    <Wand2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Số hiệu văn bản</label>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={form.documentNumber}
                  onChange={(e) => setForm({ ...form, documentNumber: e.target.value })}
                  placeholder="VD: 315/QNU-HCTH"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
                {form.direction === 'OUTGOING' && (
                  <button
                    type="button"
                    onClick={suggestNumber}
                    title="Gợi ý số hiệu"
                    className="px-2.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"
                  >
                    <Wand2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Loại văn bản</label>
              <select
                value={form.documentType}
                onChange={(e) => setForm({ ...form, documentType: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                <option value="Công văn">Công văn</option>
                <option value="Quyết định">Quyết định</option>
                <option value="Thông báo">Thông báo</option>
                <option value="Báo cáo">Báo cáo</option>
                <option value="Kế hoạch">Kế hoạch</option>
                <option value="Tờ trình">Tờ trình</option>
                <option value="Hướng dẫn">Hướng dẫn</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Lĩnh vực nghiệp vụ</label>
              <input
                type="text"
                value={form.categoryField}
                onChange={(e) => setForm({ ...form, categoryField: e.target.value })}
                placeholder="VD: Đào tạo, CNTT, Hành chính..."
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs font-medium text-slate-700">Trích yếu nội dung *</label>
              <button
                type="button"
                onClick={runAiAndDuplicateCheck}
                className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700"
              >
                <Sparkles className="w-3.5 h-3.5" /> Kiểm tra trùng & Gợi ý AI
              </button>
            </div>
            <input
              type="text"
              required
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder="Nhập trích yếu nội dung công văn..."
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-blue-500"
            />
          </div>

          {duplicates.length > 0 && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-800">
                <AlertTriangle className="w-4 h-4" /> Phát hiện {duplicates.length} công văn có thể trùng lặp:
              </div>
              {duplicates.map((d) => (
                <div key={d.DocumentId} className="text-xs text-amber-900">
                  • #{d.DocumentId} [{d.DocumentNumber || d.IncomingNumber || 'Chưa cấp số'}] {d.Title}
                </div>
              ))}
            </div>
          )}

          {aiSuggestion && (
            <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-200 text-xs text-blue-900 space-y-1">
              <div className="font-semibold flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" /> Đề xuất AI nội bộ QNU:
              </div>
              {aiSuggestion.suggestedUnit && (
                <div>
                  Đơn vị gợi ý phụ trách: <strong>{aiSuggestion.suggestedUnit.name}</strong> ({aiSuggestion.suggestedUnit.reason})
                </div>
              )}
              {aiSuggestion.summary && <div>Tóm tắt: {aiSuggestion.summary}</div>}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Nội dung chi tiết / Tóm tắt</label>
            <textarea
              rows={3}
              value={form.contentSummary}
              onChange={(e) => setForm({ ...form, contentSummary: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-blue-500"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Cơ quan ban hành</label>
              <input
                type="text"
                value={form.issuingOrg}
                onChange={(e) => setForm({ ...form, issuingOrg: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Người ký</label>
              <input
                type="text"
                value={form.signerName}
                onChange={(e) => setForm({ ...form, signerName: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Ngày ban hành</label>
              <input
                type="date"
                value={form.issueDate}
                onChange={(e) => setForm({ ...form, issueDate: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            {form.direction === 'INCOMING' && (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Ngày tiếp nhận</label>
                <input
                  type="date"
                  value={form.receivedDate}
                  onChange={(e) => setForm({ ...form, receivedDate: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
            )}
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Hạn xử lý</label>
              <input
                type="date"
                value={form.dueDate}
                onChange={(e) => setForm({ ...form, dueDate: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Độ khẩn</label>
              <select
                value={form.urgency}
                onChange={(e) => setForm({ ...form, urgency: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                <option value="THUONG">Thường</option>
                <option value="KHAN">Khẩn</option>
                <option value="THUONG_KHAN">Thượng khẩn</option>
                <option value="HOA_TOC">Hỏa tốc</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Độ mật</label>
              <select
                value={form.confidentiality}
                onChange={(e) => setForm({ ...form, confidentiality: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                <option value="THUONG">Thường</option>
                <option value="MAT">Mật</option>
                <option value="TOI_MAT">Tối mật</option>
                <option value="TUYET_MAT">Tuyệt mật</option>
              </select>
            </div>
            {form.direction === 'OUTGOING' && (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Số cấp phê duyệt</label>
                <select
                  value={form.approvalLevelRequired}
                  onChange={(e) => setForm({ ...form, approvalLevelRequired: Number(e.target.value) })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  <option value={1}>1 cấp duyệt</option>
                  <option value={2}>2 cấp duyệt</option>
                  <option value={3}>3 cấp duyệt</option>
                </select>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Đơn vị quản lý / soạn thảo</label>
              <select
                value={form.departmentId}
                onChange={(e) => setForm({ ...form, departmentId: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                <option value="">-- Chọn đơn vị --</option>
                {departments.map((d) => (
                  <option key={d.DepartmentId} value={d.DepartmentId}>
                    {d.Name}
                  </option>
                ))}
              </select>
            </div>
            {form.direction === 'INCOMING' && (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Đơn vị phụ trách xử lý</label>
                <select
                  value={form.assignedUnitId}
                  onChange={(e) => setForm({ ...form, assignedUnitId: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  <option value="">-- Chưa chỉ định --</option>
                  {departments.map((d) => (
                    <option key={d.DepartmentId} value={d.DepartmentId}>
                      {d.Name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {form.direction === 'OUTGOING' && (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">Nơi nhận văn bản</label>
              <div className="flex flex-wrap gap-2">
                {departments.map((d) => {
                  const active = form.recipientDepartmentIds.includes(d.DepartmentId);
                  return (
                    <button
                      type="button"
                      key={d.DepartmentId}
                      onClick={() => toggleRecipient(d.DepartmentId)}
                      className={`px-2.5 py-1 text-xs rounded-lg border transition-colors ${
                        active
                          ? 'bg-blue-50 border-blue-300 text-blue-700 font-medium'
                          : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {d.Name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {isEdit && (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Ghi chú phiên bản chỉnh sửa</label>
              <input
                type="text"
                value={form.changeNote}
                onChange={(e) => setForm({ ...form, changeNote: e.target.value })}
                placeholder="VD: Điều chỉnh thể thức và trích yếu theo góp ý của Lãnh đạo"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
          )}

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {saving ? 'Đang lưu...' : isEdit ? 'Lưu thay đổi (Tạo phiên bản)' : 'Lưu công văn'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
