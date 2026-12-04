import React, { useEffect, useState } from 'react';
import { Check, Clock, RotateCcw, Send, ThumbsUp, ThumbsDown, Eye, UserCheck, History, Shield } from 'lucide-react';
import { apiFetch } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { TaskStatusBadge, UrgencyBadge } from '../components/StatusBadge';

export default function TasksPage({ searchQuery = '', onOpenDoc }) {
  const { user } = useAuth();
  const [tasks, setTasks] = useState([]);
  const [staff, setStaff] = useState([]);
  const [onlyMine, setOnlyMine] = useState(user?.roleCode === 'CHUYEN_VIEN');
  const [overdue, setOverdue] = useState(false);
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const [activeTask, setActiveTask] = useState(null);
  const [progress, setProgress] = useState(50);
  const [report, setReport] = useState('');

  const [reassignTask, setReassignTask] = useState(null);
  const [newAssigneeId, setNewAssigneeId] = useState('');
  const [reassignReason, setReassignReason] = useState('');

  const [taskHistory, setTaskHistory] = useState(null);

  // Delegation modal for LANH_DAO
  const [showDelegations, setShowDelegations] = useState(false);
  const [delegations, setDelegations] = useState([]);
  const [delTo, setDelTo] = useState('');
  const [delStart, setDelStart] = useState(new Date().toISOString().slice(0, 10));
  const [delEnd, setDelEnd] = useState('');
  const [delReason, setDelReason] = useState('');

  async function load() {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ onlyMine: String(onlyMine), overdue: String(overdue) });
      if (statusFilter) qs.set('status', statusFilter);
      if (searchQuery) qs.set('search', searchQuery);
      const [res, dir] = await Promise.all([apiFetch(`/tasks?${qs.toString()}`), apiFetch('/users/directory')]);
      setTasks(res.tasks || []);
      setStaff(dir.users || []);
    } catch {}
    setLoading(false);
  }

  useEffect(() => {
    load();
  }, [onlyMine, overdue, statusFilter, searchQuery]);

  async function openDelegationPanel() {
    setShowDelegations(true);
    try {
      const res = await apiFetch('/admin/delegations');
      setDelegations(res.delegations || []);
    } catch {}
  }

  async function createDelegation(e) {
    e.preventDefault();
    try {
      const res = await apiFetch('/admin/delegations', {
        method: 'POST',
        body: JSON.stringify({
          toUserId: Number(delTo),
          startDate: delStart,
          endDate: delEnd,
          reason: delReason,
        }),
      });
      setMsg(res.message);
      setDelReason('');
      openDelegationPanel();
    } catch (ex) {
      setErr(ex.message);
    }
  }

  async function revokeDelegation(id) {
    await apiFetch(`/admin/delegations/${id}`, { method: 'DELETE' });
    openDelegationPanel();
  }

  async function acknowledge(id) {
    setErr('');
    setMsg('');
    try {
      const res = await apiFetch(`/tasks/${id}/acknowledge`, { method: 'POST' });
      setMsg(res.message);
      load();
    } catch (ex) {
      setErr(ex.message);
    }
  }

  async function submitProgress(submitForApproval) {
    try {
      const res = await apiFetch(`/tasks/${activeTask.TaskId}/progress`, {
        method: 'PATCH',
        body: JSON.stringify({ progressPercent: Number(progress), resultReport: report, submitForApproval }),
      });
      setMsg(res.message);
      setActiveTask(null);
      load();
    } catch (ex) {
      setErr(ex.message);
    }
  }

  async function submitReassign(e) {
    e.preventDefault();
    try {
      const res = await apiFetch(`/tasks/${reassignTask.TaskId}/reassign`, {
        method: 'POST',
        body: JSON.stringify({ newAssigneeId: Number(newAssigneeId), reason: reassignReason }),
      });
      setMsg(res.message);
      setReassignTask(null);
      setReassignReason('');
      load();
    } catch (ex) {
      setErr(ex.message);
    }
  }

  async function viewHistory(id) {
    try {
      const res = await apiFetch(`/tasks/${id}/history`);
      setTaskHistory({ id, items: res.history || [] });
    } catch (ex) {
      setErr(ex.message);
    }
  }

  async function submitReturn(id) {
    const r = window.prompt('Nhập lý do trả lại nhiệm vụ (tối thiểu 5 ký tự):');
    if (!r) return;
    try {
      const res = await apiFetch(`/tasks/${id}/return`, { method: 'POST', body: JSON.stringify({ reason: r }) });
      setMsg(res.message);
      load();
    } catch (ex) {
      setErr(ex.message);
    }
  }

  async function submitExtension(id) {
    const dt = window.prompt('Nhập ngày đề nghị gia hạn (YYYY-MM-DD):', new Date().toISOString().slice(0, 10));
    if (!dt) return;
    const reason = window.prompt('Nhập lý do đề nghị gia hạn (tối thiểu 5 ký tự):');
    if (!reason) return;
    try {
      const res = await apiFetch(`/tasks/${id}/request-extension`, {
        method: 'POST',
        body: JSON.stringify({ requestedDate: dt, reason }),
      });
      setMsg(res.message);
      load();
    } catch (ex) {
      setErr(ex.message);
    }
  }

  async function reviewExtension(id, approved) {
    try {
      const res = await apiFetch(`/tasks/${id}/review-extension`, {
        method: 'POST',
        body: JSON.stringify({ approved }),
      });
      setMsg(res.message);
      load();
    } catch (ex) {
      setErr(ex.message);
    }
  }

  async function reviewResult(id, approved) {
    const comment = window.prompt(approved ? 'Nhận xét phê duyệt:' : 'Lý do yêu cầu xử lý lại (tối thiểu 5 ký tự):');
    if (comment === null) return;
    try {
      const res = await apiFetch(`/tasks/${id}/review-result`, {
        method: 'POST',
        body: JSON.stringify({ approved, comment }),
      });
      setMsg(res.message);
      load();
    } catch (ex) {
      setErr(ex.message);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Công việc & Tiến độ xử lý</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Theo dõi phân công chủ trì/phối hợp, điều chuyển phụ trách, báo cáo kết quả, gia hạn và phê duyệt
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {user?.roleCode === 'LANH_DAO' && (
            <button
              onClick={openDelegationPanel}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100"
            >
              <Shield className="w-3.5 h-3.5" /> Ủy quyền Lãnh đạo
            </button>
          )}
          {user?.roleCode !== 'CHUYEN_VIEN' && (
            <label className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 bg-white cursor-pointer">
              <input type="checkbox" checked={onlyMine} onChange={(e) => setOnlyMine(e.target.checked)} />
              Chỉ việc của tôi
            </label>
          )}
          <label className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 bg-white cursor-pointer">
            <input type="checkbox" checked={overdue} onChange={(e) => setOverdue(e.target.checked)} />
            Quá hạn
          </label>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 text-xs font-medium border border-slate-200 rounded-lg bg-white"
          >
            <option value="">Tất cả trạng thái</option>
            <option value="CHUA_TIEP_NHAN">Chưa tiếp nhận</option>
            <option value="DA_TIEP_NHAN">Đã tiếp nhận</option>
            <option value="DANG_XU_LY">Đang xử lý</option>
            <option value="CHO_XAC_NHAN">Chờ xác nhận KQ</option>
            <option value="YEU_CAU_XU_LY_LAI">Yêu cầu xử lý lại</option>
            <option value="TRA_LAI">Đã trả lại</option>
            <option value="DA_HOAN_THANH">Đã hoàn thành</option>
          </select>
        </div>
      </div>

      {err && <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700">{err}</div>}
      {msg && <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-700">{msg}</div>}

      <div className="space-y-3">
        {loading ? (
          <div className="bg-white p-10 rounded-xl border border-slate-200 text-center text-sm text-slate-500">
            Đang tải danh sách nhiệm vụ...
          </div>
        ) : tasks.length === 0 ? (
          <div className="bg-white p-10 rounded-xl border border-slate-200 text-center text-sm text-slate-500">
            Không có nhiệm vụ nào phù hợp bộ lọc.
          </div>
        ) : (
          tasks.map((t) => {
            const isAssignee = t.AssignedToUserId === user?.userId;
            const isLeader = user?.roleCode === 'LANH_DAO';
            const isOverdue =
              t.DueDate &&
              new Date(t.ExtendedDueDate || t.DueDate) < new Date(new Date().toDateString()) &&
              !['DA_HOAN_THANH', 'TRA_LAI', 'DA_HUY'].includes(t.Status);

            return (
              <div
                key={t.TaskId}
                className="bg-white p-5 rounded-xl border border-slate-200/80 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-4"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-bold text-blue-700">
                      {t.DocumentNumber || t.IncomingNumber || `#${t.DocumentId}`}
                    </span>
                    <UrgencyBadge urgency={t.Urgency} />
                    <TaskStatusBadge status={t.Status} />
                    <span className="px-2 py-0.5 text-[11px] font-medium rounded bg-slate-100 text-slate-700">
                      {t.RoleInTask === 'CHU_TRI' ? 'Chủ trì' : 'Phối hợp'}
                    </span>
                    {isOverdue && (
                      <span className="px-2 py-0.5 text-[11px] font-semibold rounded bg-rose-50 text-rose-700 border border-rose-200">
                        Quá hạn
                      </span>
                    )}
                  </div>
                  <button
                    onClick={() => onOpenDoc(t.DocumentId)}
                    className="text-sm font-bold text-slate-900 hover:text-blue-700 text-left"
                  >
                    {t.DocumentTitle}
                  </button>
                  <div className="text-xs text-slate-600">
                    <strong>Chỉ đạo:</strong> {t.Instruction}
                  </div>
                  <div className="text-[11px] text-slate-500 flex flex-wrap gap-x-4 gap-y-1">
                    <span>
                      Người thực hiện: <strong>{t.AssignedToName}</strong> ({t.AssignedToDeptName || '—'})
                    </span>
                    <span>Người giao: {t.AssignedByName}</span>
                    {t.DueDate && <span>Hạn: {t.DueDate.slice(0, 10)}</span>}
                    {t.ExtensionStatus === 'PENDING' && (
                      <span className="text-amber-700 font-semibold">
                        Đang xin gia hạn đến {t.ExtendedDueDate?.slice(0, 10)} ({t.ExtensionReason})
                      </span>
                    )}
                  </div>
                  {t.ResultReport && (
                    <div className="p-2.5 rounded-lg bg-emerald-50/70 border border-emerald-200 text-xs text-emerald-900">
                      <strong>Báo cáo kết quả:</strong> {t.ResultReport}
                    </div>
                  )}
                  {t.ReturnReason && (
                    <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800">
                      <strong>Lý do trả lại:</strong> {t.ReturnReason}
                    </div>
                  )}
                </div>

                <div className="flex flex-col sm:items-end gap-2 shrink-0">
                  <div className="flex items-center gap-2 w-40">
                    <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div className="h-full bg-blue-600" style={{ width: `${t.ProgressPercent}%` }} />
                    </div>
                    <span className="text-xs font-semibold text-slate-700 tabular-nums">{t.ProgressPercent}%</span>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    <button
                      onClick={() => onOpenDoc(t.DocumentId)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 hover:bg-slate-50"
                    >
                      <Eye className="w-3.5 h-3.5" /> Công văn
                    </button>
                    <button
                      onClick={() => viewHistory(t.TaskId)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 hover:bg-slate-50"
                      title="Lịch sử xử lý / gia hạn / điều chuyển"
                    >
                      <History className="w-3.5 h-3.5" />
                    </button>

                    {isAssignee && t.Status === 'CHUA_TIEP_NHAN' && (
                      <>
                        <button
                          onClick={() => acknowledge(t.TaskId)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700"
                        >
                          <Check className="w-3.5 h-3.5" /> Nhận việc
                        </button>
                        <button
                          onClick={() => submitReturn(t.TaskId)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-rose-200 text-rose-700 hover:bg-rose-50"
                        >
                          <RotateCcw className="w-3.5 h-3.5" /> Trả lại
                        </button>
                      </>
                    )}

                    {isAssignee && ['DA_TIEP_NHAN', 'DANG_XU_LY', 'YEU_CAU_XU_LY_LAI'].includes(t.Status) && (
                      <>
                        <button
                          onClick={() => {
                            setActiveTask(t);
                            setProgress(t.ProgressPercent || 50);
                            setReport(t.ResultReport || '');
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700"
                        >
                          <Send className="w-3.5 h-3.5" /> Cập nhật / Báo cáo
                        </button>
                        <button
                          onClick={() => submitExtension(t.TaskId)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 hover:bg-slate-50"
                        >
                          <Clock className="w-3.5 h-3.5" /> Xin gia hạn
                        </button>
                      </>
                    )}

                    {isLeader && !['DA_HOAN_THANH', 'DA_HUY'].includes(t.Status) && (
                      <button
                        onClick={() => {
                          setReassignTask(t);
                          setNewAssigneeId('');
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 hover:bg-slate-50"
                      >
                        <UserCheck className="w-3.5 h-3.5" /> Điều chuyển
                      </button>
                    )}

                    {isLeader && t.ExtensionStatus === 'PENDING' && (
                      <>
                        <button
                          onClick={() => reviewExtension(t.TaskId, true)}
                          className="px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 text-white"
                        >
                          Duyệt gia hạn
                        </button>
                        <button
                          onClick={() => reviewExtension(t.TaskId, false)}
                          className="px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-rose-600 text-white"
                        >
                          Từ chối gia hạn
                        </button>
                      </>
                    )}

                    {isLeader && t.Status === 'CHO_XAC_NHAN' && (
                      <>
                        <button
                          onClick={() => reviewResult(t.TaskId, true)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700"
                        >
                          <ThumbsUp className="w-3.5 h-3.5" /> Duyệt hoàn thành
                        </button>
                        <button
                          onClick={() => reviewResult(t.TaskId, false)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-rose-600 text-white hover:bg-rose-700"
                        >
                          <ThumbsDown className="w-3.5 h-3.5" /> Xử lý lại
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Progress Modal */}
      {activeTask && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-lg p-6 space-y-4">
            <h3 className="text-base font-bold text-slate-900">Cập nhật tiến độ & Báo cáo kết quả #{activeTask.TaskId}</h3>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Tiến độ hoàn thành: {progress}%</label>
              <input type="range" min="0" max="100" step="10" value={progress} onChange={(e) => setProgress(e.target.value)} className="w-full" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Báo cáo kết quả xử lý</label>
              <textarea
                rows={4}
                value={report}
                onChange={(e) => setReport(e.target.value)}
                placeholder="Mô tả kết quả thực hiện..."
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button onClick={() => setActiveTask(null)} className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-200">
                Đóng
              </button>
              <button onClick={() => submitProgress(false)} className="px-3 py-2 text-xs font-semibold rounded-lg bg-slate-900 text-white">
                Lưu tiến độ
              </button>
              <button onClick={() => submitProgress(true)} className="px-3 py-2 text-xs font-semibold rounded-lg bg-blue-600 text-white">
                Nộp báo cáo trình duyệt
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reassign Modal */}
      {reassignTask && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form onSubmit={submitReassign} className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-md p-6 space-y-4">
            <h3 className="text-base font-bold text-slate-900">Điều chuyển / Phân công lại nhiệm vụ #{reassignTask.TaskId}</h3>
            <select
              required
              value={newAssigneeId}
              onChange={(e) => setNewAssigneeId(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
            >
              <option value="">-- Chọn cán bộ tiếp nhận mới --</option>
              {staff.map((s) => (
                <option key={s.UserId} value={s.UserId}>
                  {s.FullName} ({s.DepartmentName || s.RoleCode})
                </option>
              ))}
            </select>
            <input
              type="text"
              required
              placeholder="Lý do phân công lại..."
              value={reassignReason}
              onChange={(e) => setReassignReason(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setReassignTask(null)} className="px-3 py-2 text-xs rounded-lg border border-slate-200">
                Hủy
              </button>
              <button type="submit" className="px-3 py-2 text-xs font-semibold rounded-lg bg-blue-600 text-white">
                Xác nhận điều chuyển
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Task History Modal */}
      {taskHistory && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-lg p-6 space-y-3">
            <h3 className="text-base font-bold text-slate-900">Lịch sử phân công & gia hạn nhiệm vụ #{taskHistory.id}</h3>
            <div className="max-h-72 overflow-y-auto space-y-2">
              {taskHistory.items.length === 0 ? (
                <div className="text-xs text-slate-500">Chưa có lịch sử biến động.</div>
              ) : (
                taskHistory.items.map((h) => {
                  const actionMap = {
                    ASSIGN: 'Phân công xử lý',
                    REASSIGN: 'Điều chuyển phụ trách',
                    EXTENSION_REQ: 'Đề nghị gia hạn',
                    EXTENSION_DECISION: 'Phê duyệt gia hạn',
                    RETURN: 'Trả lại nhiệm vụ',
                    CANCEL: 'Hủy nhiệm vụ',
                  };
                  return (
                    <div key={h.HistoryId} className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs">
                      <div className="font-semibold text-slate-900">{actionMap[h.ActionType] || h.ActionType}</div>
                    {h.NewAssigneeName && (
                      <div>
                        {h.OldAssigneeName ? `${h.OldAssigneeName} → ` : ''}
                        {h.NewAssigneeName}
                      </div>
                    )}
                    {h.NewDueDate && (
                      <div>
                        Hạn: {h.OldDueDate ? `${String(h.OldDueDate).slice(0, 10)} → ` : ''}
                        {String(h.NewDueDate).slice(0, 10)}
                      </div>
                    )}
                    <div className="text-slate-600">{h.Reason}</div>
                    <div className="text-[11px] text-slate-400">
                      {h.ChangedByName} · {new Date(h.ChangedAt).toLocaleString('vi-VN')}
                    </div>
                  </div>
                  );
                })
              )}
            </div>
            <div className="flex justify-end">
              <button onClick={() => setTaskHistory(null)} className="px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 text-white">
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delegation Modal for LANH_DAO */}
      {showDelegations && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-2xl p-6 space-y-4">
            <h3 className="text-base font-bold text-slate-900">Ủy quyền Lãnh đạo có thời hạn & phạm vi cụ thể</h3>
            <form onSubmit={createDelegation} className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4 rounded-xl bg-slate-50 border border-slate-200">
              <select
                required
                value={delTo}
                onChange={(e) => setDelTo(e.target.value)}
                className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg"
              >
                <option value="">-- Chọn người nhận ủy quyền --</option>
                {staff
                  .filter((s) => s.UserId !== user?.userId)
                  .map((s) => (
                    <option key={s.UserId} value={s.UserId}>
                      {s.FullName} ({s.DepartmentName})
                    </option>
                  ))}
              </select>
              <input
                type="text"
                required
                placeholder="Lý do ủy quyền (VD: Đi công tác)..."
                value={delReason}
                onChange={(e) => setDelReason(e.target.value)}
                className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg"
              />
              <input type="date" required value={delStart} onChange={(e) => setDelStart(e.target.value)} className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg" />
              <input type="date" required value={delEnd} onChange={(e) => setDelEnd(e.target.value)} className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg" />
              <div className="sm:col-span-2 flex justify-end">
                <button type="submit" className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 text-white">
                  Tạo ủy quyền
                </button>
              </div>
            </form>

            <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-xl">
              {delegations.map((dl) => (
                <div key={dl.DelegationId} className="p-3 text-xs flex items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold text-slate-900">
                      {dl.FromUserName} → {dl.ToUserName}
                    </div>
                    <div className="text-slate-500">
                      {String(dl.StartDate).slice(0, 10)} đến {String(dl.EndDate).slice(0, 10)} · {dl.Reason}
                    </div>
                  </div>
                  {dl.IsActive ? (
                    <button onClick={() => revokeDelegation(dl.DelegationId)} className="px-2.5 py-1 rounded border border-rose-200 text-rose-600">
                      Thu hồi
                    </button>
                  ) : (
                    <span className="text-slate-400">Đã thu hồi</span>
                  )}
                </div>
              ))}
            </div>
            <div className="flex justify-end">
              <button onClick={() => setShowDelegations(false)} className="px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 text-white">
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
