require('dotenv').config();
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const db = require('./db');

async function seed() {
  console.log('Đang khởi tạo dữ liệu mẫu cho Công văn số QNU...');

  // 1. Roles
  const roles = [
    { code: 'ADMIN', name: 'Quản trị viên hệ thống', desc: 'Quản trị tài khoản, phân quyền, đơn vị, nhật ký kiểm toán và bảo mật' },
    { code: 'VAN_THU', name: 'Văn thư', desc: 'Tiếp nhận, đăng ký, cấp số, kiểm tra thể thức, phát hành và lưu trữ văn bản' },
    { code: 'LANH_DAO', name: 'Lãnh đạo', desc: 'Chỉ đạo, phân công xử lý, phê duyệt và ký số văn bản theo thẩm quyền' },
    { code: 'CHUYEN_VIEN', name: 'Chuyên viên', desc: 'Tiếp nhận nhiệm vụ, xử lý, soạn thảo dự thảo và báo cáo kết quả' },
  ];
  for (const r of roles) {
    await db.query(
      `IF NOT EXISTS (SELECT 1 FROM dbo.Roles WHERE Code = @code)
       INSERT INTO dbo.Roles (Code, Name, Description) VALUES (@code, @name, @desc)`,
      r
    );
  }

  // 2. Permissions
  const perms = [
    ['AUDIT_VIEW', 'AUDIT', 'Xem nhật ký kiểm toán (Chỉ ADMIN)'],
    ['USER_MANAGE', 'USERS', 'Quản lý tài khoản và phân quyền'],
    ['DEPT_MANAGE', 'DEPARTMENTS', 'Quản lý cơ cấu đơn vị'],
    ['DOC_INCOMING_REGISTER', 'DOCUMENTS', 'Tiếp nhận và đăng ký văn bản đến'],
    ['DOC_OUTGOING_DRAFT', 'DOCUMENTS', 'Soạn thảo dự thảo văn bản đi'],
    ['DOC_ASSIGN', 'TASKS', 'Phân công xử lý công văn'],
    ['DOC_APPROVE_SIGN', 'DOCUMENTS', 'Phê duyệt và ký số văn bản'],
    ['DOC_PUBLISH', 'DOCUMENTS', 'Cấp số và phát hành văn bản đi'],
    ['DOC_ARCHIVE', 'ARCHIVE', 'Lưu trữ và quản lý hồ sơ'],
    ['SECURITY_MANAGE', 'SECURITY', 'Quản lý phiên đăng nhập và cảnh báo bảo mật'],
  ];
  for (const [code, mod, desc] of perms) {
    await db.query(
      `IF NOT EXISTS (SELECT 1 FROM dbo.Permissions WHERE Code = @code)
       INSERT INTO dbo.Permissions (Code, Module, Description) VALUES (@code, @mod, @desc)`,
      { code, mod, desc }
    );
  }

  // 3. Departments (Trường Đại học Quy Nhơn)
  const depts = [
    { code: 'BGH', name: 'Ban Giám hiệu', type: 'Ban Giám hiệu', parent: null },
    { code: 'PHC_TH', name: 'Phòng Hành chính - Tổng hợp', type: 'Phòng ban', parent: 'BGH' },
    { code: 'PDT', name: 'Phòng Đào tạo', type: 'Phòng ban', parent: 'BGH' },
    { code: 'PKHCN', name: 'Phòng Khoa học Công nghệ & Hợp tác Quốc tế', type: 'Phòng ban', parent: 'BGH' },
    { code: 'KCNTT', name: 'Khoa Công nghệ thông tin', type: 'Khoa', parent: 'BGH' },
    { code: 'TT_CNTT', name: 'Trung tâm Công nghệ thông tin & Truyền thông', type: 'Trung tâm', parent: 'BGH' },
  ];
  for (const d of depts) {
    await db.query(
      `IF NOT EXISTS (SELECT 1 FROM dbo.Departments WHERE Code = @code)
       BEGIN
         DECLARE @pid INT = (SELECT TOP 1 DepartmentId FROM dbo.Departments WHERE Code = @parent);
         INSERT INTO dbo.Departments (Code, Name, UnitType, ParentId) VALUES (@code, @name, @type, @pid);
       END`,
      d
    );
  }

  // 4. Users (Mật khẩu mặc định đã băm bcryptjs; tài khoản mẫu dùng ngay cho demo, có thêm 1 tài khoản bắt buộc đổi MK lần đầu)
  const adminHash = await bcrypt.hash('Admin@QNU2026', 10);
  const staffHash = await bcrypt.hash('Qnu@2026', 10);

  const users = [
    {
      staffCode: 'QNU-AD001',
      username: 'admin',
      hash: adminHash,
      fullName: 'Quản trị hệ thống QNU',
      email: 'admin@qnu.edu.vn',
      phone: '02563846156',
      position: 'Quản trị viên hệ thống',
      deptCode: 'TT_CNTT',
      roleCode: 'ADMIN',
      mustChange: false,
      emailVerified: true,
      phoneVerified: true,
    },
    {
      staffCode: 'QNU-VT001',
      username: 'vanthu_qnu',
      hash: staffHash,
      fullName: 'Nguyễn Thị Minh Hạnh',
      email: 'vanthu@qnu.edu.vn',
      phone: '0914100201',
      position: 'Văn thư trường',
      deptCode: 'PHC_TH',
      roleCode: 'VAN_THU',
      mustChange: false,
      emailVerified: true,
      phoneVerified: true,
    },
    {
      staffCode: 'QNU-LD001',
      username: 'lanhdao_qnu',
      hash: staffHash,
      fullName: 'PGS.TS. Trần Quốc Tuấn',
      email: 'hieupho@qnu.edu.vn',
      phone: '0914100202',
      position: 'Phó Hiệu trưởng',
      deptCode: 'BGH',
      roleCode: 'LANH_DAO',
      mustChange: false,
      emailVerified: true,
      phoneVerified: true,
    },
    {
      staffCode: 'QNU-CV001',
      username: 'chuyenvien_qnu',
      hash: staffHash,
      fullName: 'Lê Hoàng Nam',
      email: 'namlh@qnu.edu.vn',
      phone: '0914100203',
      position: 'Chuyên viên chính',
      deptCode: 'KCNTT',
      roleCode: 'CHUYEN_VIEN',
      mustChange: false,
      emailVerified: true,
      phoneVerified: true,
    },
    {
      staffCode: 'QNU-CV002',
      username: 'qnu-cv002',
      hash: staffHash,
      fullName: 'Phạm Thu Thảo',
      email: 'thaopt@qnu.edu.vn',
      phone: '0914100204',
      position: 'Chuyên viên Đào tạo',
      deptCode: 'PDT',
      roleCode: 'CHUYEN_VIEN',
      mustChange: true,
      emailVerified: false,
      phoneVerified: false,
    },
  ];

  for (const u of users) {
    await db.query(
      `IF NOT EXISTS (SELECT 1 FROM dbo.Users WHERE Username = @username OR StaffCode = @staffCode)
       BEGIN
         DECLARE @did INT = (SELECT TOP 1 DepartmentId FROM dbo.Departments WHERE Code = @deptCode);
         INSERT INTO dbo.Users (
           StaffCode, Username, PasswordHash, FullName, Email, Phone,
           EmailVerified, PhoneVerified, Position, DepartmentId, RoleCode,
           MustChangePassword, IsActive
         )
         VALUES (
           @staffCode, @username, @hash, @fullName, @email, @phone,
           @emailVerified, @phoneVerified, @position, @did, @roleCode,
           @mustChange, 1
         );
         DECLARE @uid INT = SCOPE_IDENTITY();
         INSERT INTO dbo.UserRoles (UserId, RoleCode, AssignedBy) VALUES (@uid, @roleCode, @uid);
       END`,
      u
    );
  }

  // Update HeadUserId for BGH
  await db.query(`
    UPDATE d SET d.HeadUserId = u.UserId
    FROM dbo.Departments d
    JOIN dbo.Users u ON u.Username = 'lanhdao_qnu'
    WHERE d.Code = 'BGH' AND d.HeadUserId IS NULL
  `);

  // 5. Seed Documents & Processing Tasks & AuditLogs (only if Documents table is empty)
  const docCountRes = await db.query('SELECT COUNT(*) AS cnt FROM dbo.Documents');
  if (Number(docCountRes.recordset[0].cnt) === 0) {
    const uRows = (await db.query('SELECT UserId, Username FROM dbo.Users')).recordset;
    const uMap = Object.fromEntries(uRows.map((x) => [x.Username, x.UserId]));
    const dRows = (await db.query('SELECT DepartmentId, Code FROM dbo.Departments')).recordset;
    const dMap = Object.fromEntries(dRows.map((x) => [x.Code, x.DepartmentId]));

    // Incoming Doc 1 (Đang xử lý)
    const inc1 = await db.query(
      `INSERT INTO dbo.Documents (
        Direction, IncomingNumber, DocumentNumber, Title, ContentSummary, DocumentType,
        IssuingOrg, SignerName, IssueDate, ReceivedDate, DueDate,
        Confidentiality, Urgency, Status, DepartmentId, AssignedUnitId, CreatedBy, AiSummary, AiSuggestedUnit
      )
      OUTPUT INSERTED.DocumentId
      VALUES (
        'INCOMING', N'ĐẾN-2026/001', N'1420/BGDĐT-CNTT',
        N'Triển khai kế hoạch chuyển đổi số và quản lý văn bản điện tử năm học 2026-2027',
        N'Bộ Giáo dục và Đào tạo đề nghị các cơ sở giáo dục đại học hoàn thiện hạ tầng văn bản điện tử, ký số và đảm bảo an toàn thông tin theo tiêu chuẩn cấp độ 2.',
        N'Công văn', N'Bộ Giáo dục và Đào tạo', N'Thứ trưởng Hoàng Minh Sơn',
        '2026-11-18', '2026-11-20', '2026-12-10',
        'THUONG', 'KHAN', N'Đang xử lý', @deptId, @unitId, @createdBy,
        N'Yêu cầu QNU triển khai hệ thống văn bản điện tử tích hợp ký số trước quý I/2027.',
        N'Khoa Công nghệ thông tin'
      )`,
      { deptId: dMap.PHC_TH, unitId: dMap.KCNTT, createdBy: uMap.vanthu_qnu }
    );
    const inc1Id = inc1.recordset[0].DocumentId;

    await db.query(
      `INSERT INTO dbo.DocumentStatusHistory (DocumentId, FromStatus, ToStatus, ChangedBy, Note)
       VALUES
         (@docId, NULL, N'Chờ tiếp nhận', @vt, N'Tiếp nhận từ trục liên thông văn bản'),
         (@docId, N'Chờ tiếp nhận', N'Đã tiếp nhận', @vt, N'Kiểm tra thể thức hợp lệ và vào sổ đến ĐẾN-2026/001'),
         (@docId, N'Đã tiếp nhận', N'Chờ phân công', @vt, N'Trình Ban Giám hiệu cho ý kiến chỉ đạo'),
         (@docId, N'Chờ phân công', N'Đang xử lý', @ld, N'Giao Khoa CNTT chủ trì tham mưu kế hoạch thực hiện')`,
      { docId: inc1Id, vt: uMap.vanthu_qnu, ld: uMap.lanhdao_qnu }
    );

    await db.query(
      `INSERT INTO dbo.DocumentProcessing (
        DocumentId, AssignedToUserId, AssignedByUserId, RoleInTask, Instruction,
        Priority, DueDate, Status, ProgressPercent, AcknowledgedAt
      )
      VALUES (
        @docId, @cv, @ld, 'CHU_TRI',
        N'Rà soát hiện trạng hạ tầng Công văn số QNU, đề xuất lộ trình nâng cấp bảo mật và báo cáo trước 10/12.',
        'CAO', '2026-12-10', 'DANG_XU_LY', 60, SYSDATETIME()
      )`,
      { docId: inc1Id, cv: uMap.chuyenvien_qnu, ld: uMap.lanhdao_qnu }
    );

    // Incoming Doc 2 (Chờ tiếp nhận)
    await db.query(
      `INSERT INTO dbo.Documents (
        Direction, IncomingNumber, DocumentNumber, Title, ContentSummary, DocumentType,
        IssuingOrg, SignerName, IssueDate, ReceivedDate, DueDate,
        Confidentiality, Urgency, Status, DepartmentId, AssignedUnitId, CreatedBy
      )
      VALUES (
        'INCOMING', N'ĐẾN-2026/002', N'88/UBND-VX',
        N'V/v phối hợp tổ chức Hội thảo Khoa học Quốc gia tại Bình Định năm 2026',
        N'UBND tỉnh đề nghị Trường Đại học Quy Nhơn cử đầu mối chuyên môn và báo cáo tham luận.',
        N'Công văn', N'UBND Tỉnh Bình Định', N'Phó Chủ tịch Lâm Hải Giang',
        '2026-11-25', '2026-11-26', '2026-12-15',
        'MAT', 'HOA_TOC', N'Chờ phân công', @deptId, @unitId, @createdBy
      )`,
      { deptId: dMap.PHC_TH, unitId: dMap.PKHCN, createdBy: uMap.vanthu_qnu }
    );

    // Outgoing Doc 1 (Đã phát hành & Ký số)
    const out1 = await db.query(
      `INSERT INTO dbo.Documents (
        Direction, DocumentNumber, Title, ContentSummary, DocumentType,
        IssuingOrg, SignerName, IssueDate, DueDate,
        Confidentiality, Urgency, Status, DepartmentId, CreatedBy, ApprovedBy, SignedBy, PublishedBy, PublishedAt
      )
      OUTPUT INSERTED.DocumentId
      VALUES (
        'OUTGOING', N'315/QNU-HCTH',
        N'Quy chế quản lý và sử dụng hệ thống Công văn số QNU',
        N'Ban hành quy trình tiếp nhận, luân chuyển, ký số và lưu trữ văn bản điện tử áp dụng toàn Trường Đại học Quy Nhơn.',
        N'Quyết định', N'Trường Đại học Quy Nhơn', N'PGS.TS. Trần Quốc Tuấn',
        '2026-11-21', '2026-11-30',
        'THUONG', 'THUONG', N'Đã phát hành', @deptId, @cv, @ld, @ld, @vt, SYSDATETIME()
      )`,
      { deptId: dMap.PHC_TH, cv: uMap.chuyenvien_qnu, ld: uMap.lanhdao_qnu, vt: uMap.vanthu_qnu }
    );
    const out1Id = out1.recordset[0].DocumentId;

    await db.query(
      `INSERT INTO dbo.DocumentVersions (DocumentId, VersionNumber, Title, ContentSummary, ChangeNote, CreatedBy)
       VALUES (@docId, 1, N'Quy chế quản lý và sử dụng hệ thống Công văn số QNU', N'Phiên bản chính thức đã ban hành', N'Phát hành bản v1.0', @cv)`,
      { docId: out1Id, cv: uMap.chuyenvien_qnu }
    );

    await db.query(
      `INSERT INTO dbo.DocumentSignatures (DocumentId, SignerUserId, CertificateSerial, SignatureHash, VerificationStatus)
       VALUES (@docId, @ld, 'QNU-CA-2026-9981A', @sigHash, 'VALID')`,
      {
        docId: out1Id,
        ld: uMap.lanhdao_qnu,
        sigHash: crypto.createHash('sha256').update(`QNU-SIGN-${out1Id}`).digest('hex'),
      }
    );

    await db.query(
      `INSERT INTO dbo.DocumentRecipients (DocumentId, DepartmentId, DeliveryStatus, ConfirmedAt)
       VALUES (@docId, @kcntt, 'DA_TIEP_NHAN', SYSDATETIME()), (@docId, @pdt, 'DA_GUI', NULL)`,
      { docId: out1Id, kcntt: dMap.KCNTT, pdt: dMap.PDT }
    );

    // Outgoing Doc 2 (Chờ phê duyệt)
    await db.query(
      `INSERT INTO dbo.Documents (
        Direction, DocumentNumber, Title, ContentSummary, DocumentType,
        IssuingOrg, SignerName, IssueDate, DueDate,
        Confidentiality, Urgency, Status, DepartmentId, CreatedBy
      )
      VALUES (
        'OUTGOING', N'DỰ THẢO-2026/019',
        N'Báo cáo tổng kết công tác kiểm định chất lượng giáo dục năm 2026',
        N'Dự thảo báo cáo trình Ban Giám hiệu xem xét phê duyệt trước khi ký số gửi Cục Quản lý chất lượng.',
        N'Báo cáo', N'Trường Đại học Quy Nhơn', N'PGS.TS. Trần Quốc Tuấn',
        '2026-12-01', '2026-12-18',
        'THUONG', 'KHAN', N'Chờ phê duyệt', @deptId, @cv
      )`,
      { deptId: dMap.PDT, cv: uMap.chuyenvien_qnu }
    );

    // Archived Doc
    await db.query(
      `INSERT INTO dbo.Documents (
        Direction, IncomingNumber, DocumentNumber, Title, ContentSummary, DocumentType,
        IssuingOrg, SignerName, IssueDate, ReceivedDate,
        Confidentiality, Urgency, Status, DepartmentId, AssignedUnitId, CreatedBy,
        ArchivedAt, ArchiveBoxCode, RetentionYears
      )
      VALUES (
        'INCOMING', N'ĐẾN-2025/412', N'990/BGDĐT-GDĐH',
        N'Hướng dẫn tuyển sinh đại học chính quy năm 2025-2026',
        N'Hồ sơ đã hoàn thành xử lý và chuyển lưu trữ cố định tại kho văn thư năm 2025.',
        N'Hướng dẫn', N'Bộ Giáo dục và Đào tạo', N'Vụ Giáo dục Đại học',
        '2025-03-15', '2025-03-17',
        'THUONG', 'THUONG', N'Đã lưu trữ', @deptId, @unitId, @vt,
        '2025-09-01', N'HOP-2025-DT-04', 20
      )`,
      { deptId: dMap.PHC_TH, unitId: dMap.PDT, vt: uMap.vanthu_qnu }
    );

    // Notifications
    await db.query(
      `INSERT INTO dbo.Notifications (UserId, Type, Title, Message, RelatedEntityType, RelatedEntityId)
       VALUES
         (@cv, 'TASK_ASSIGNED', N'Nhiệm vụ mới cần xử lý', N'Bạn được giao chủ trì công văn 1420/BGDĐT-CNTT (Hạn: 10/12/2026)', 'DOCUMENT', @inc1Id),
         (@ld, 'DOC_APPROVAL', N'Văn bản chờ phê duyệt', N'Dự thảo Báo cáo tổng kết kiểm định chất lượng năm 2026 đang chờ duyệt', 'DOCUMENT', @out1Id)`,
      { cv: uMap.chuyenvien_qnu, ld: uMap.lanhdao_qnu, inc1Id, out1Id }
    );

    // AuditLogs (SYSTEM_INIT + sample logins matching screenshot aesthetic)
    await db.query(
      `INSERT INTO dbo.AuditLogs (UserId, Username, RoleCode, Action, EntityType, EntityId, Details, IpAddress, Result, Severity)
       VALUES
         (@ad, 'admin', 'ADMIN', 'SYSTEM_INIT', 'SYSTEM', '#1', N'Khởi tạo hệ thống quản lý văn bản Công văn số QNU...', '127.0.0.1', 'SUCCESS', 'INFO'),
         (@ad, 'admin', 'ADMIN', 'LOGIN_SUCCESS', 'AUTH', '#1', N'Đăng nhập thành công với vai trò [ADMIN]', '::1', 'SUCCESS', 'INFO')`,
      { ad: uMap.admin }
    );
  }

  console.log('Khởi tạo dữ liệu mẫu CongVanSoQNU thành công!');
}

if (require.main === module) {
  seed()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('Lỗi seed dữ liệu:', err);
      process.exit(1);
    });
}

module.exports = { seed };
