import React, { useEffect, useState } from 'react';
import {
  FileInput,
  FileOutput,
  Clock,
  CheckCircle2,
  AlertTriangle,
  Download,
  RefreshCw,
} from 'lucide-react';
import { apiFetch, downloadSecureFile } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { DOC_STATUS_LABELS, DocStatusBadge, ROLE_LABELS, UrgencyBadge } from '../components/StatusBadge';

export default function DashboardPage({ onOpenDoc, onNavigate }) {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    try {
      const res = await apiFetch('/dashboard');
      setData(res);
    } catch {}
    setLoading(false);
  }

  useEffect(() => {
    load();
  }, []);

  const s = data?.summary || {};

  const kpis = [
    {
      label: 'Văn bản đến (trong phạm vi)',
      value: s.IncomingCount ?? 0,
      icon: FileInput,
      color: 'text-blue-600 bg-blue-50',
      tab: 'incoming',
    },
    {
      label: 'Văn bản đi (trong phạm vi)',
      value: s.OutgoingCount ?? 0,
      icon: FileOutput,
      color: 'text-indigo-600 bg-indigo-50',
      tab: 'outgoing',
    },
    {
      label: 'Nhiệm vụ quá hạn',
      value: s.OverdueTasks ?? 0,
      icon: AlertTriangle,
      color: 'text-rose-600 bg-rose-50',
      tab: 'tasks',
    },
    {
      label: 'Tỷ lệ hoàn thành',
      value: `${s.completionRate ?? 100}%`,
      sub: `TB ${s.avgProcessingHours ?? 0} giờ/nhiệm vụ`,
      icon: CheckCircle2,
      color: 'text-emerald-600 bg-emerald-50',
      tab: 'tasks',
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Tổng quan điều hành Công văn số QNU</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Xin chào <strong>{user?.fullName}</strong> ({user?.position || ROLE_LABELS[user?.roleCode] || user?.roleCode}) · Số liệu đồng bộ trực tiếp từ cơ sở dữ liệu SQL Server 2022
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => downloadSecureFile('/documents/export/excel', 'BaoCao_CongVanQNU.xlsx')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
          >
            <Download className="w-3.5 h-3.5 text-emerald-600" /> Xuất Excel
          </button>
          <button
            onClick={() => downloadSecureFile('/documents/export/pdf', 'BaoCao_CongVanQNU.pdf')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
          >
            <Download className="w-3.5 h-3.5 text-rose-600" /> Xuất PDF
          </button>
          <button
            onClick={load}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Làm mới
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {kpis.map((k) => {
          const Icon = k.icon;
          return (
            <button
              key={k.label}
              onClick={() => onNavigate(k.tab)}
              className="text-left bg-white p-5 rounded-xl border border-slate-200/80 shadow-xs hover:border-blue-300 transition-colors"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">{k.label}</span>
                <div className={`w-9 h-9 rounded-lg flex items-center justify-center ${k.color}`}>
                  <Icon className="w-4 h-4" />
                </div>
              </div>
              <div className="text-2xl font-bold text-slate-900 mt-2 tabular-nums">{k.value}</div>
              {k.sub && <div className="text-xs text-slate-500 mt-1">{k.sub}</div>}
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="bg-white p-5 rounded-xl border border-slate-200/80 shadow-xs space-y-4">
          <h2 className="text-sm font-bold text-slate-900">Phân bố trạng thái công văn</h2>
          <div className="space-y-3">
            {(data?.statusBreakdown || []).map((row, i) => {
              const total = Math.max(1, Number(s.TotalDocuments || 1));
              const pct = Math.round((Number(row.Cnt) / total) * 100);
              return (
                <div key={i} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-700">
                      [{row.Direction === 'INCOMING' ? 'Đến' : 'Đi'}] {DOC_STATUS_LABELS[row.Status] || row.Status}
                    </span>
                    <span className="font-semibold text-slate-900 tabular-nums">{row.Cnt}</span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${row.Direction === 'INCOMING' ? 'bg-blue-600' : 'bg-indigo-500'}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
          <div className="pt-3 border-t border-slate-100 grid grid-cols-3 gap-2 text-center text-xs">
            <div className="p-2 rounded-lg bg-slate-50">
              <div className="text-slate-400">Chưa nhận</div>
              <div className="font-bold text-slate-900 mt-0.5">{s.UnacknowledgedTasks ?? 0}</div>
            </div>
            <div className="p-2 rounded-lg bg-blue-50">
              <div className="text-blue-600">Đang xử lý</div>
              <div className="font-bold text-blue-900 mt-0.5">{s.InProgressTasks ?? 0}</div>
            </div>
            <div className="p-2 rounded-lg bg-emerald-50">
              <div className="text-emerald-600">Hoàn thành</div>
              <div className="font-bold text-emerald-900 mt-0.5">{s.CompletedTasks ?? 0}</div>
            </div>
          </div>
        </div>

        <div className="lg:col-span-2 bg-white p-5 rounded-xl border border-slate-200/80 shadow-xs">
          <h2 className="text-sm font-bold text-slate-900 mb-3">Thống kê hiệu quả xử lý theo đơn vị</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 uppercase">
                  <th className="py-2.5 pr-3 font-semibold">Đơn vị</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Công văn</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Nhiệm vụ</th>
                  <th className="py-2.5 pl-3 font-semibold text-right">Hoàn thành</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(data?.departmentPerformance || []).map((d) => (
                  <tr key={d.DepartmentName} className="hover:bg-slate-50">
                    <td className="py-2.5 pr-3 font-medium text-slate-900">{d.DepartmentName}</td>
                    <td className="py-2.5 px-3 text-right tabular-nums">{d.DocCount}</td>
                    <td className="py-2.5 px-3 text-right tabular-nums">{d.TaskCount}</td>
                    <td className="py-2.5 pl-3 text-right font-semibold text-emerald-700 tabular-nums">
                      {d.CompletedTaskCount}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200/80 shadow-xs overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <Clock className="w-4 h-4 text-blue-600" /> Công văn cập nhật gần đây
          </h2>
        </div>
        <div className="divide-y divide-slate-100">
          {(data?.recentDocuments || []).map((doc) => (
            <button
              key={doc.DocumentId}
              onClick={() => onOpenDoc(doc.DocumentId)}
              className="w-full px-5 py-3.5 text-left hover:bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-2 transition-colors"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                  <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">
                    {doc.Direction === 'INCOMING' ? 'ĐẾN' : 'ĐI'}
                  </span>
                  <span className="text-blue-700">{doc.DocumentNumber || doc.IncomingNumber || `#${doc.DocumentId}`}</span>
                  <span className="truncate">{doc.Title}</span>
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  {doc.DepartmentName || 'QNU'} · Cập nhật: {new Date(doc.UpdatedAt).toLocaleString('vi-VN')}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <UrgencyBadge urgency={doc.Urgency} />
                <DocStatusBadge status={doc.Status} />
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
