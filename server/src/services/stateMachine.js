// Bộ trạng thái chuẩn hóa thống nhất giữa DB, Backend và Frontend (Section III.4, III.5, III.6)
const DOC_STATUS_LABELS = {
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

const INCOMING_STATES = [
  'CHO_TIEP_NHAN',
  'DA_TIEP_NHAN',
  'CHO_PHAN_CONG',
  'DANG_XU_LY',
  'CHO_XAC_NHAN',
  'YEU_CAU_XU_LY_LAI',
  'DA_HOAN_THANH',
  'LUU_TRU',
];

const OUTGOING_STATES = [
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

const TASK_STATES = [
  'CHUA_TIEP_NHAN',
  'DA_TIEP_NHAN',
  'DANG_XU_LY',
  'CHO_XAC_NHAN',
  'YEU_CAU_XU_LY_LAI',
  'DA_HOAN_THANH',
  'TRA_LAI',
  'DA_HUY',
];

// Lưu ý Section II.2 & III.1: ADMIN KHÔNG mặc nhiên phê duyệt/ký/phát hành văn bản thay Văn thư/Lãnh đạo
const INCOMING_TRANSITIONS = {
  CHO_TIEP_NHAN: {
    DA_TIEP_NHAN: ['VAN_THU'],
  },
  DA_TIEP_NHAN: {
    CHO_PHAN_CONG: ['VAN_THU'],
  },
  CHO_PHAN_CONG: {
    DANG_XU_LY: ['LANH_DAO'],
  },
  DANG_XU_LY: {
    CHO_XAC_NHAN: ['CHUYEN_VIEN', 'LANH_DAO'],
  },
  CHO_XAC_NHAN: {
    DA_HOAN_THANH: ['LANH_DAO'],
    YEU_CAU_XU_LY_LAI: ['LANH_DAO'],
  },
  YEU_CAU_XU_LY_LAI: {
    DANG_XU_LY: ['CHUYEN_VIEN', 'LANH_DAO'],
    CHO_XAC_NHAN: ['CHUYEN_VIEN'],
  },
  DA_HOAN_THANH: {
    LUU_TRU: ['VAN_THU'],
  },
  LUU_TRU: {},
};

const OUTGOING_TRANSITIONS = {
  DU_THAO: {
    CHO_PHE_DUYET: ['CHUYEN_VIEN', 'VAN_THU'],
  },
  CHO_PHE_DUYET: {
    DA_PHE_DUYET: ['LANH_DAO'],
    YEU_CAU_CHINH_SUA: ['LANH_DAO'],
  },
  YEU_CAU_CHINH_SUA: {
    DU_THAO: ['CHUYEN_VIEN', 'VAN_THU'],
    CHO_PHE_DUYET: ['CHUYEN_VIEN', 'VAN_THU'],
  },
  DA_PHE_DUYET: {
    CHO_KY_SO: ['LANH_DAO', 'VAN_THU'],
    DA_KY: ['LANH_DAO'],
  },
  CHO_KY_SO: {
    DA_KY: ['LANH_DAO'],
    YEU_CAU_CHINH_SUA: ['LANH_DAO'],
  },
  DA_KY: {
    CHO_PHAT_HANH: ['VAN_THU'],
    DA_PHAT_HANH: ['VAN_THU'],
  },
  CHO_PHAT_HANH: {
    DA_PHAT_HANH: ['VAN_THU'],
  },
  DA_PHAT_HANH: {
    LUU_TRU: ['VAN_THU'],
    THU_HOI: ['VAN_THU', 'LANH_DAO'],
  },
  THU_HOI: {
    LUU_TRU: ['VAN_THU'],
  },
  LUU_TRU: {},
};

const REASON_REQUIRED_TARGETS = new Set([
  'YEU_CAU_XU_LY_LAI',
  'YEU_CAU_CHINH_SUA',
  'THU_HOI',
]);

function validateTransition(direction, fromStatus, toStatus, roleCode, note = '', hasDelegatedApprove = false) {
  const table = direction === 'INCOMING' ? INCOMING_TRANSITIONS : OUTGOING_TRANSITIONS;
  const allowedNext = table[fromStatus];
  if (!allowedNext) {
    return { valid: false, reason: `Trạng thái hiện tại "${DOC_STATUS_LABELS[fromStatus] || fromStatus}" không hợp lệ.` };
  }
  const allowedRoles = allowedNext[toStatus];
  if (!allowedRoles) {
    const validTargets = Object.keys(allowedNext).map((k) => `${k} (${DOC_STATUS_LABELS[k] || k})`);
    return {
      valid: false,
      reason: `Không thể chuyển từ "${DOC_STATUS_LABELS[fromStatus] || fromStatus}" sang "${DOC_STATUS_LABELS[toStatus] || toStatus}" trái quy trình. Bước hợp lệ tiếp theo: ${
        validTargets.length ? validTargets.join(', ') : 'Không có'
      }.`,
    };
  }
  const effectiveRoleOk = allowedRoles.includes(roleCode) || (hasDelegatedApprove && allowedRoles.includes('LANH_DAO'));
  if (!effectiveRoleOk) {
    return {
      valid: false,
      reason: `Vai trò [${roleCode}] không có thẩm quyền chuyển trạng thái sang "${DOC_STATUS_LABELS[toStatus] || toStatus}". Yêu cầu: ${allowedRoles.join(' hoặc ')}.`,
    };
  }
  if (REASON_REQUIRED_TARGETS.has(toStatus) && String(note || '').trim().length < 5) {
    return {
      valid: false,
      reason: `Bắt buộc nhập lý do tối thiểu 5 ký tự khi chuyển sang trạng thái "${DOC_STATUS_LABELS[toStatus] || toStatus}".`,
    };
  }
  return { valid: true };
}

module.exports = {
  DOC_STATUS_LABELS,
  INCOMING_STATES,
  OUTGOING_STATES,
  TASK_STATES,
  INCOMING_TRANSITIONS,
  OUTGOING_TRANSITIONS,
  validateTransition,
};
