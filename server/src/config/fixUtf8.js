require('dotenv').config();
const db = require('./db');

async function fixUtf8() {
  console.log('Đang sửa chuẩn hóa dữ liệu UTF-8 tiếng Việt trong CongVanSoQNU...');

  // 1. Permissions
  const permUpdates = [
    ['SYSTEM_CONFIG', 'Quản lý cấu hình dùng chung và danh mục độ khẩn, độ mật'],
    ['BACKUP_MANAGE', 'Sao lưu và kiểm thử phục hồi cơ sở dữ liệu'],
    ['SESSION_MANAGE_ALL', 'Giám sát và thu hồi phiên đăng nhập toàn hệ thống'],
    ['DOC_RECALL', 'Thu hồi hoặc đính chính văn bản đã phát hành'],
    ['TASK_HANDLE', 'Tiếp nhận, cập nhật tiến độ và báo cáo kết quả nhiệm vụ'],
    ['DELEGATE_AUTHORITY', 'Ủy quyền chỉ đạo và phê duyệt có thời hạn'],
  ];
  for (const [code, desc] of permUpdates) {
    await db.query(`UPDATE dbo.Permissions SET Description = @desc WHERE Code = @code`, { code, desc });
  }

  // 2. StaffRegistry
  const staffUpdates = [
    ['QNU-CV003', 'Nguyễn Văn Hùng', 'Chuyên viên Công nghệ thông tin'],
    ['QNU-CV004', 'Trần Thị Lan Anh', 'Chuyên viên Khảo thí'],
    ['QNU-LD002', 'TS. Võ Minh Đức', 'Trưởng khoa Công nghệ thông tin'],
  ];
  for (const [code, fullName, position] of staffUpdates) {
    await db.query(`UPDATE dbo.StaffRegistry SET FullName = @fullName, Position = @position WHERE StaffCode = @code`, {
      code,
      fullName,
      position,
    });
  }

  // 3. SystemConfigs
  const cfgUpdates = [
    ['CATALOG.CONFIDENTIALITY', 'Thường, Mật, Tối mật, Tuyệt mật', 'Danh mục phân loại độ mật thống nhất toàn hệ thống'],
    ['CATALOG.URGENCY', 'Thường, Khẩn, Thượng khẩn, Hỏa tốc', 'Danh mục phân loại độ khẩn thống nhất toàn hệ thống'],
    ['SECURITY.LOCKOUT_MINUTES', '15', 'Thời gian khóa tạm thời khi vượt ngưỡng đăng nhập sai (phút)'],
    ['SECURITY.MAX_FAILED_LOGINS', '5', 'Số lần đăng nhập sai tối đa trước khi khóa tạm 15 phút'],
    ['SECURITY.REQUIRE_MFA_HIGH_ROLES', 'false', 'Bắt buộc bật xác thực đa yếu tố TOTP đối với tài khoản Quản trị viên và Lãnh đạo'],
    ['UPLOAD.MAX_FILE_MB', '15', 'Dung lượng tối đa của mỗi tệp đính kèm (MB)'],
  ];
  for (const [key, val, desc] of cfgUpdates) {
    await db.query(`UPDATE dbo.SystemConfigs SET ConfigValue = @val, Description = @desc WHERE ConfigKey = @key`, {
      key,
      val,
      desc,
    });
  }

  // 4. DocumentTemplates
  const tplUpdates = [
    [
      'CV_HANH_CHINH',
      'Công văn hành chính chuẩn Trường Đại học Quy Nhơn',
      'Công văn',
      'Về việc [Nội dung chính của công văn]',
      'Kính gửi: [Cơ quan hoặc đơn vị tiếp nhận]\n\nThực hiện chỉ đạo của Ban Giám hiệu Trường Đại học Quy Nhơn về [căn cứ pháp lý/nhiệm vụ], Nhà trường trân trọng đề nghị Quý đơn vị phối hợp thực hiện các nội dung sau:\n1. ...\n2. ...\n\nTrân trọng.',
    ],
    [
      'TO_TRINH',
      'Tờ trình phê duyệt kế hoạch hoặc kinh phí',
      'Tờ trình',
      'Tờ trình về việc [Tên kế hoạch hoặc đề xuất]',
      'Kính gửi: Ban Giám hiệu Trường Đại học Quy Nhơn\n\nCăn cứ nhu cầu thực tế tại đơn vị, [Tên đơn vị] kính trình Ban Giám hiệu xem xét phê duyệt:\n- Mục tiêu:\n- Nội dung thực hiện:\n- Thời gian và dự kiến kết quả:\n\nKính trình Ban Giám hiệu xem xét, quyết định.',
    ],
    [
      'BAO_CAO',
      'Báo cáo kết quả thực hiện nhiệm vụ',
      'Báo cáo',
      'Báo cáo kết quả [Tên nhiệm vụ hoặc chuyên đề]',
      '1. Tình hình triển khai:\n2. Kết quả đạt được:\n3. Hạn chế và đề xuất kiến nghị:',
    ],
  ];
  for (const [code, name, docType, titleTpl, bodyTpl] of tplUpdates) {
    await db.query(
      `UPDATE dbo.DocumentTemplates
       SET Name = @name, DocumentType = @docType, TitleTemplate = @titleTpl, BodyTemplate = @bodyTpl
       WHERE Code = @code`,
      { code, name, docType, titleTpl, bodyTpl }
    );
  }

  // 5. DocumentSequences
  const yr = new Date().getFullYear();
  await db.query(`UPDATE dbo.DocumentSequences SET Prefix = @p WHERE SequenceKey = @k`, {
    k: `INCOMING_${yr}`,
    p: `ĐẾN-${yr}/`,
  });

  console.log('Đã sửa xong toàn bộ dữ liệu tiếng Việt UTF-8!');
}

fixUtf8()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
