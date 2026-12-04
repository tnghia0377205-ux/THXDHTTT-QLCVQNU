import React, { useEffect, useState } from 'react';
import { RefreshCw, User, ShieldAlert, CheckCircle, ShieldCheck, Download } from 'lucide-react';
import { apiFetch, downloadSecureFile } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { AUDIT_ACTION_LABELS, AuditActionBadge } from '../components/StatusBadge';

export default function AuditLogsPage({ searchQuery = '' }) {
  const { user } = useAuth();
  const [logs, setLogs] = useState([]);
  const [actions, setActions] = useState([]);
  const [securityEvents, setSecurityEvents] = useState([]);
  const [action, setAction] = useState('');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('audit');
  const [chainStatus, setChainStatus] = useState(null);

  if (user?.roleCode !== 'ADMIN') {
    return (
      <div className="bg-white p-10 rounded-2xl border border-rose-200 text-center space-y-2">
        <ShieldAlert className="w-10 h-10 text-rose-600 mx-auto" />
        <h2 className="text-lg font-bold text-slate-900">Không có quyền truy cập Nhật ký thao tác</h2>
        <p className="text-sm text-slate-500">
          Theo chính sách bảo mật Công văn số QNU, chỉ Quản trị viên hệ thống (ADMIN) mới được phép xem nhật ký kiểm toán.
        </p>
      </div>
    );
  }

  async function load() {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ page: String(page), pageSize: '25' });
      if (searchQuery) qs.set('search', searchQuery);
      if (action) qs.set('action', action);

      const [logRes, secRes] = await Promise.all([
        apiFetch(`/audit-logs?${qs.toString()}`),
        apiFetch('/audit-logs/security-events'),
      ]);
      setLogs(logRes.logs || []);
      setTotal(logRes.total || 0);
      setActions(logRes.actions || []);
      setSecurityEvents(secRes.events || []);
    } catch {}
    setLoading(false);
  }

  useEffect(() => {
    setPage(1);
  }, [searchQuery]);

  useEffect(() => {
    load();
  }, [page, action, searchQuery]);

  async function verifyChain() {
    try {
      const res = await apiFetch('/audit-logs/verify-chain');
      setChainStatus(res);
    } catch {}
  }

  async function resolveEvent(id) {
    await apiFetch(`/audit-logs/security-events/${id}/resolve`, { method: 'POST' });
    load();
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Nhật ký thao tác hệ thống</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Ghi vết toàn diện mọi hành vi: đăng nhập, tạo sửa xóa công văn, cấp quyền và đổi mật khẩu của các tài khoản
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex rounded-lg border border-slate-200 bg-white p-1">
            <button
              onClick={() => setTab('audit')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md ${
                tab === 'audit' ? 'bg-slate-900 text-white' : 'text-slate-600'
              }`}
            >
              Nhật ký thao tác ({total})
            </button>
            <button
              onClick={() => setTab('security')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md ${
                tab === 'security' ? 'bg-rose-600 text-white' : 'text-slate-600'
              }`}
            >
              Cảnh báo bảo mật ({securityEvents.filter((e) => !e.Resolved).length})
            </button>
          </div>
          <button
            onClick={verifyChain}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
          >
            <ShieldCheck className="w-3.5 h-3.5" /> Kiểm chứng toàn vẹn
          </button>
          <button
            onClick={() => downloadSecureFile('/audit-logs/export', `NhatKyKiemToan_QNU_${Date.now()}.csv`)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
          >
            <Download className="w-3.5 h-3.5" /> Xuất tệp CSV
          </button>
          <button
            onClick={load}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 shadow-xs"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Làm mới nhật ký
          </button>
        </div>
      </div>

      {chainStatus && (
        <div
          className={`p-3 rounded-xl border text-xs font-medium ${
            chainStatus.valid
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          {chainStatus.valid
            ? `Chuỗi băm toàn vẹn AuditLog hợp lệ (${chainStatus.checkedCount} bản ghi mới được kiểm chứng, không phát hiện sửa đổi).`
            : `Cảnh báo: Chuỗi băm bị gãy tại bản ghi #${chainStatus.brokenAt}!`}
        </div>
      )}

      {tab === 'audit' ? (
        <>
          <div className="bg-white p-4 rounded-xl border border-slate-200/80 shadow-xs flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="text-xs font-semibold text-slate-600">Lọc theo loại hành vi:</span>
              <select
                value={action}
                onChange={(e) => {
                  setAction(e.target.value);
                  setPage(1);
                }}
                className="min-w-[240px] px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                <option value="">Tất cả loại hành vi</option>
                {actions.map((a) => (
                  <option key={a} value={a}>
                    {AUDIT_ACTION_LABELS[a] || a}
                  </option>
                ))}
              </select>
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
                <thead className="bg-slate-50/70 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="py-3.5 px-4 font-semibold">Thời gian</th>
                    <th className="py-3.5 px-4 font-semibold">Tài khoản</th>
                    <th className="py-3.5 px-4 font-semibold">Hành động</th>
                    <th className="py-3.5 px-4 font-semibold">Đối tượng</th>
                    <th className="py-3.5 px-4 font-semibold">Chi tiết thao tác</th>
                    <th className="py-3.5 px-4 font-semibold text-right">Địa chỉ IP</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading ? (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-slate-500">
                        Đang tải nhật ký kiểm toán...
                      </td>
                    </tr>
                  ) : logs.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-slate-500">
                        Không có bản ghi nhật ký phù hợp.
                      </td>
                    </tr>
                  ) : (
                    logs.map((log) => (
                      <tr key={log.AuditLogId} className="hover:bg-slate-50/70">
                        <td className="py-3.5 px-4 whitespace-nowrap font-mono text-[11.5px] text-slate-600">
                          {new Date(log.CreatedAt).toLocaleString('sv-SE').replace('T', ' ')}
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <span className="inline-flex items-center gap-1.5 font-medium text-slate-800">
                            <User className="w-3.5 h-3.5 text-slate-400" />
                            {log.Username || 'system'}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <AuditActionBadge action={log.Action} />
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap font-medium text-slate-700">
                          {log.EntityType} {log.EntityId ? `(${log.EntityId})` : ''}
                        </td>
                        <td className="py-3.5 px-4 text-slate-700 max-w-md">{log.Details}</td>
                        <td className="py-3.5 px-4 whitespace-nowrap text-right font-mono text-[11.5px] text-slate-500">
                          {log.IpAddress}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="px-4 py-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
              <span>Tổng: {total} bản ghi (nhật ký bất biến, chỉ Quản trị viên được xem)</span>
              <div className="flex items-center gap-1.5">
                <button
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                  className="px-2.5 py-1 rounded border border-slate-200 disabled:opacity-40"
                >
                  Trước
                </button>
                <span className="px-2">Trang {page}</span>
                <button
                  disabled={page * 25 >= total}
                  onClick={() => setPage((p) => p + 1)}
                  className="px-2.5 py-1 rounded border border-slate-200 disabled:opacity-40"
                >
                  Sau
                </button>
              </div>
            </div>
          </div>
        </>
      ) : (
        <div className="bg-white rounded-xl border border-slate-200/80 shadow-xs divide-y divide-slate-100">
          {securityEvents.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">Chưa ghi nhận cảnh báo bảo mật bất thường nào.</div>
          ) : (
            securityEvents.map((ev) => (
              <div key={ev.EventId} className="p-4 flex items-center justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                    <span className="px-2 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200">
                      {ev.Severity}
                    </span>
                    <span>{ev.EventType}</span>
                    {ev.Username && <span className="text-slate-500">· {ev.Username}</span>}
                  </div>
                  <div className="text-xs text-slate-600 mt-1">{ev.Details}</div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    IP: {ev.IpAddress} · {new Date(ev.CreatedAt).toLocaleString('vi-VN')}
                  </div>
                </div>
                {ev.Resolved ? (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                    <CheckCircle className="w-4 h-4" /> Đã xử lý
                  </span>
                ) : (
                  <button
                    onClick={() => resolveEvent(ev.EventId)}
                    className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-900 text-white"
                  >
                    Đánh dấu đã xử lý
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
