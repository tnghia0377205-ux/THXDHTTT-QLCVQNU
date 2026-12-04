import React from 'react';
import { Lock, ShieldAlert } from 'lucide-react';

export const DOC_STATUS_LABELS = {
  CHO_TIEP_NHAN: 'Chờ tiếp nhận',
  DA_TIEP_NHAN: 'Đã tiếp nhận',
  CHO_PHAN_CONG: 'Chờ phân công',
  DANG_XU_LY: 'Đang xử lý',
  CHO_XAC_NHAN: 'Chờ xác nhận kết quả',
  YEU_CAU_XU_LY_LAI: 'Yêu cầu xử lý lại',
  DA_HOAN_THANH: 'Đã hoàn thành',
  DU_THAO: 'Bản dự thảo',
  CHO_PHE_DUYET: 'Chờ phê duyệt',
  YEU_CAU_CHINH_SUA: 'Yêu cầu chỉnh sửa',
  DA_PHE_DUYET: 'Đã phê duyệt',
  CHO_KY_SO: 'Chờ ký số',
  DA_KY: 'Đã ký',
  CHO_PHAT_HANH: 'Chờ phát hành',
  DA_PHAT_HANH: 'Đã phát hành',
  THU_HOI: 'Đã thu hồi',
  LUU_TRU: 'Đã lưu trữ',
};

export const ROLE_LABELS = {
  ADMIN: 'Quản trị viên',
  VAN_THU: 'Văn thư',
  LANH_DAO: 'Lãnh đạo',
  CHUYEN_VIEN: 'Chuyên viên',
};

export const AUDIT_ACTION_LABELS = {
  SYSTEM_INIT: 'Khởi tạo hệ thống',
  LOGIN_SUCCESS: 'Đăng nhập thành công',
  LOGIN_FAILED: 'Đăng nhập thất bại',
  LOGIN_BLOCKED: 'Tài khoản bị chặn',
  LOGOUT: 'Đăng xuất',
  LOGOUT_ALL_DEVICES: 'Đăng xuất mọi thiết bị',
  CHANGE_PASSWORD: 'Đổi mật khẩu',
  CREATE_USER: 'Cấp tài khoản',
  UPDATE_USER: 'Cập nhật tài khoản',
  RESET_PASSWORD: 'Đặt lại mật khẩu',
  DEACTIVATE_USER: 'Vô hiệu hóa tài khoản',
  ACTIVATE_USER: 'Kích hoạt tài khoản',
  UNLOCK_USER: 'Mở khóa tài khoản',
  CREATE_INCOMING_DOC: 'Tiếp nhận văn bản đến',
  CREATE_OUTGOING_DRAFT: 'Tạo dự thảo văn bản đi',
  UPDATE_DOCUMENT: 'Cập nhật công văn',
  TRANSITION_DOC: 'Chuyển trạng thái văn bản',
  DIGITAL_SIGN_DOC: 'Ký số văn bản',
  PUBLISH_DOC: 'Phát hành văn bản',
  SOFT_DELETE_DOCUMENT: 'Chuyển thùng rác',
  RESTORE_DOCUMENT: 'Khôi phục văn bản',
  ASSIGN_TASK: 'Phân công nhiệm vụ',
  REASSIGN_TASK: 'Điều chuyển nhiệm vụ',
  ACKNOWLEDGE_TASK: 'Tiếp nhận nhiệm vụ',
  UPDATE_TASK_PROGRESS: 'Cập nhật tiến độ',
  SUBMIT_TASK_RESULT: 'Báo cáo kết quả',
  APPROVE_TASK_RESULT: 'Phê duyệt kết quả',
  REJECT_TASK_RESULT: 'Yêu cầu xử lý lại',
  UNAUTHORIZED_ACCESS: 'Truy cập trái quyền',
  UNAUTHORIZED_DOC_ACCESS: 'Truy cập văn bản trái phép',
  EXPORT_EXCEL: 'Xuất sổ Excel',
  EXPORT_PDF: 'Xuất báo cáo PDF',
  EXPORT_AUDIT_LOGS: 'Xuất nhật ký kiểm toán',
  CREATE_DB_BACKUP: 'Sao lưu cơ sở dữ liệu',
  VERIFY_DB_BACKUP: 'Kiểm thử phục hồi',
  UPDATE_SYSTEM_CONFIG: 'Cập nhật cấu hình',
};

export function RoleBadge({ role }) {
  const map = {
    ADMIN: { label: 'Quản trị viên', cls: 'bg-violet-50 text-violet-700 border-violet-200' },
    VAN_THU: { label: 'Văn thư', cls: 'bg-sky-50 text-sky-700 border-sky-200' },
    LANH_DAO: { label: 'Lãnh đạo', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
    CHUYEN_VIEN: { label: 'Chuyên viên', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  };
  const item = map[role] || { label: role, cls: 'bg-slate-100 text-slate-700 border-slate-200' };
  return (
    <span className={`inline-flex items-center px-2 py-0.5 text-[11px] font-semibold rounded-md border ${item.cls}`}>
      {item.label}
    </span>
  );
}

export function UrgencyBadge({ urgency }) {
  const map = {
    HOA_TOC: { label: 'Hỏa tốc', cls: 'bg-rose-50 text-rose-700 border-rose-200' },
    THUONG_KHAN: { label: 'Thượng khẩn', cls: 'bg-orange-50 text-orange-700 border-orange-200' },
    KHAN: { label: 'Khẩn', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
    THUONG: { label: 'Thường', cls: 'bg-slate-100 text-slate-600 border-slate-200' },
  };
  const item = map[urgency] || map.THUONG;
  return (
    <span className={`inline-flex items-center px-2 py-0.5 text-xs font-medium rounded-full border ${item.cls}`}>
      {item.label}
    </span>
  );
}

export function ConfidentialityBadge({ level }) {
  if (level === 'TUYET_MAT') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-bold rounded-full bg-red-100 text-red-800 border border-red-300">
        <ShieldAlert className="w-3 h-3" /> Tuyệt mật
      </span>
    );
  }
  if (level === 'TOI_MAT') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-semibold rounded-full bg-red-50 text-red-700 border border-red-200">
        <ShieldAlert className="w-3 h-3" /> Tối mật
      </span>
    );
  }
  if (level === 'MAT') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-semibold rounded-full bg-orange-50 text-orange-700 border border-orange-200">
        <Lock className="w-3 h-3" /> Mật
      </span>
    );
  }
  return (
    <span className="inline-flex items-center px-2 py-0.5 text-xs font-medium rounded-full bg-slate-100 text-slate-600 border border-slate-200">
      Thường
    </span>
  );
}

export function DocStatusBadge({ status }) {
  const label = DOC_STATUS_LABELS[status] || status;
  const green = ['DA_HOAN_THANH', 'DA_PHAT_HANH', 'DA_KY', 'DA_PHE_DUYET'];
  const amber = ['CHO_TIEP_NHAN', 'CHO_PHAN_CONG', 'CHO_PHE_DUYET', 'CHO_KY_SO', 'CHO_PHAT_HANH', 'CHO_XAC_NHAN'];
  const red = ['YEU_CAU_XU_LY_LAI', 'YEU_CAU_CHINH_SUA', 'THU_HOI'];
  const blue = ['DA_TIEP_NHAN', 'DANG_XU_LY', 'DU_THAO'];

  let cls = 'bg-slate-100 text-slate-700 border-slate-200';
  if (green.includes(status)) cls = 'bg-emerald-50 text-emerald-700 border-emerald-200';
  else if (amber.includes(status)) cls = 'bg-amber-50 text-amber-700 border-amber-200';
  else if (red.includes(status)) cls = 'bg-rose-50 text-rose-700 border-rose-200';
  else if (blue.includes(status)) cls = 'bg-blue-50 text-blue-700 border-blue-200';

  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 text-xs font-medium rounded-full border ${cls}`}>
      {label}
    </span>
  );
}

export function TaskStatusBadge({ status }) {
  const map = {
    CHUA_TIEP_NHAN: { label: 'Chưa tiếp nhận', cls: 'bg-slate-100 text-slate-700 border-slate-200' },
    DA_TIEP_NHAN: { label: 'Đã tiếp nhận', cls: 'bg-sky-50 text-sky-700 border-sky-200' },
    DANG_XU_LY: { label: 'Đang xử lý', cls: 'bg-blue-50 text-blue-700 border-blue-200' },
    CHO_XAC_NHAN: { label: 'Chờ xác nhận kết quả', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
    YEU_CAU_XU_LY_LAI: { label: 'Yêu cầu xử lý lại', cls: 'bg-rose-50 text-rose-700 border-rose-200' },
    TRA_LAI: { label: 'Đã trả lại', cls: 'bg-rose-50 text-rose-700 border-rose-200' },
    DA_HUY: { label: 'Đã hủy', cls: 'bg-slate-100 text-slate-500 border-slate-200' },
    DA_HOAN_THANH: { label: 'Đã hoàn thành', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  };
  const item = map[status] || { label: status, cls: 'bg-slate-100 text-slate-700 border-slate-200' };
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 text-xs font-medium rounded-full border ${item.cls}`}>
      {item.label}
    </span>
  );
}

export function AuditActionBadge({ action }) {
  let cls = 'bg-blue-50 text-blue-700 border-blue-200';
  if (action?.includes('SUCCESS') || action?.includes('APPROVE') || action?.includes('SIGN') || action?.includes('VERIFY')) {
    cls = 'bg-emerald-50 text-emerald-700 border-emerald-200';
  } else if (action === 'SYSTEM_INIT') {
    cls = 'bg-violet-50 text-violet-700 border-violet-200';
  } else if (
    action?.includes('FAIL') ||
    action?.includes('UNAUTHORIZED') ||
    action?.includes('DENIED') ||
    action?.includes('DELETE') ||
    action?.includes('DEACTIVATE') ||
    action?.includes('BLOCKED')
  ) {
    cls = 'bg-rose-50 text-rose-700 border-rose-200';
  } else if (action?.includes('RESET') || action?.includes('MFA') || action?.includes('LOGOUT_ALL') || action?.includes('REVOKE')) {
    cls = 'bg-amber-50 text-amber-700 border-amber-200';
  }
  return (
    <span className={`inline-flex items-center px-2 py-0.5 text-[11px] font-semibold rounded-md border ${cls}`}>
      {AUDIT_ACTION_LABELS[action] || action}
    </span>
  );
}
