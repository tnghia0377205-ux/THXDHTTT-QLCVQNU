require('dotenv').config();
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const db = require('./db');
const { logAudit } = require('../services/auditService');

async function seed() {
  console.log(`Đang khởi tạo dữ liệu mẫu cho Công văn số QNU (${db.DB_CLIENT})...`);

  // 1. Roles
  const roles = [
    { code: 'ADMIN', name: 'Quản trị viên hệ thống', desc: 'Quản trị tài khoản, phân quyền, đơn vị, nhật ký kiểm toán và bảo mật' },
    { code: 'VAN_THU', name: 'Văn thư', desc: 'Tiếp nhận, đăng ký, cấp số, kiểm tra thể thức, phát hành và lưu trữ văn bản' },
    { code: 'LANH_DAO', name: 'Lãnh đạo', desc: 'Chỉ đạo, phân công xử lý, phê duyệt và ký số văn bản theo thẩm quyền' },
    { code: 'CHUYEN_VIEN', name: 'Chuyên viên', desc: 'Tiếp nhận nhiệm vụ, xử lý, soạn thảo dự thảo và báo cáo kết quả' },
  ];
  for (const r of roles) {
    const hit = await db.query(`SELECT RoleId FROM dbo.Roles WHERE Code = @code`, { code: r.code });
    if (hit.recordset.length === 0) {
      await db.query(`INSERT INTO dbo.Roles (Code, Name, Description) VALUES (@code, @name, @desc)`, r);
    }
  }

  // 2. Permissions + RolePermissions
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
    ['SYSTEM_CONFIG', 'ADMIN', 'Quản lý cấu hình dùng chung và danh mục độ khẩn/độ mật'],
    ['BACKUP_MANAGE', 'ADMIN', 'Sao lưu và kiểm thử phục hồi cơ sở dữ liệu'],
    ['SESSION_MANAGE_ALL', 'ADMIN', 'Giám sát và thu hồi phiên đăng nhập toàn hệ thống'],
    ['DOC_RECALL', 'DOCUMENTS', 'Thu hồi / đính chính văn bản đã phát hành'],
    ['TASK_HANDLE', 'TASKS', 'Tiếp nhận, cập nhật tiến độ và báo cáo kết quả nhiệm vụ'],
    ['DELEGATE_AUTHORITY', 'TASKS', 'Ủy quyền chỉ đạo, phê duyệt có thời hạn'],
  ];
  for (const [code, mod, desc] of perms) {
    const hit = await db.query(`SELECT PermissionId FROM dbo.Permissions WHERE Code = @code`, { code });
    if (hit.recordset.length === 0) {
      await db.query(`INSERT INTO dbo.Permissions (Code, Module, Description) VALUES (@code, @mod, @desc)`, {
        code,
        mod,
        desc,
      });
    }
  }

  const rolePermMap = {
    ADMIN: ['AUDIT_VIEW', 'USER_MANAGE', 'DEPT_MANAGE', 'SECURITY_MANAGE', 'SYSTEM_CONFIG', 'BACKUP_MANAGE', 'SESSION_MANAGE_ALL'],
    VAN_THU: ['DOC_INCOMING_REGISTER', 'DOC_OUTGOING_DRAFT', 'DOC_PUBLISH', 'DOC_ARCHIVE', 'DOC_RECALL'],
    LANH_DAO: ['DOC_ASSIGN', 'DOC_APPROVE_SIGN', 'TASK_HANDLE', 'DELEGATE_AUTHORITY'],
    CHUYEN_VIEN: ['DOC_OUTGOING_DRAFT', 'TASK_HANDLE'],
  };
  const roleRows = (await db.query(`SELECT RoleId, Code FROM dbo.Roles`)).recordset;
  const permRows = (await db.query(`SELECT PermissionId, Code FROM dbo.Permissions`)).recordset;
  const roleIdByCode = Object.fromEntries(roleRows.map((x) => [x.Code, x.RoleId]));
  const permIdByCode = Object.fromEntries(permRows.map((x) => [x.Code, x.PermissionId]));
  for (const [roleCode, pCodes] of Object.entries(rolePermMap)) {
    const rId = roleIdByCode[roleCode];
    if (!rId) continue;
    for (const pCode of pCodes) {
      const pId = permIdByCode[pCode];
      if (!pId) continue;
      const ex = await db.query(`SELECT RoleId FROM dbo.RolePermissions WHERE RoleId = @rId AND PermissionId = @pId`, { rId, pId });
      if (ex.recordset.length === 0) {
        await db.query(`INSERT INTO dbo.RolePermissions (RoleId, PermissionId) VALUES (@rId, @pId)`, { rId, pId });
      }
    }
  }

  // 3. Departments (Trường Đại học Quy Nhơn)
  const depts = [
    { code: 'BGH', name: 'Ban Giám hiệu', type: 'Ban Giám hiệu', parent: null, hub: false, desc: null },
    {
      code: 'PHC_TH',
      name: 'Phòng Hành chính - Tổng hợp',
      type: 'Phòng ban',
      parent: 'BGH',
      hub: true,
      desc: 'Đơn vị đầu mối tiếp nhận, đăng ký, điều phối, phát hành và quản lý toàn bộ công văn toàn Trường',
    },
    { code: 'PDT', name: 'Phòng Đào tạo', type: 'Phòng ban', parent: 'BGH', hub: false, desc: null },
    { code: 'PKHCN', name: 'Phòng Khoa học Công nghệ & Hợp tác Quốc tế', type: 'Phòng ban', parent: 'BGH', hub: false, desc: null },
    { code: 'KCNTT', name: 'Khoa Công nghệ thông tin', type: 'Khoa', parent: 'BGH', hub: false, desc: null },
    { code: 'TT_CNTT', name: 'Trung tâm Công nghệ thông tin & Truyền thông', type: 'Trung tâm', parent: 'BGH', hub: false, desc: null },
  ];
  for (const d of depts) {
    const hit = await db.query(`SELECT DepartmentId FROM dbo.Departments WHERE Code = @code`, { code: d.code });
    if (hit.recordset.length === 0) {
      let pid = null;
      if (d.parent) {
        const pRes = await db.query(`SELECT TOP 1 DepartmentId FROM dbo.Departments WHERE Code = @p`, { p: d.parent });
        pid = pRes.recordset[0]?.DepartmentId || null;
      }
      await db.query(
        `INSERT INTO dbo.Departments (Code, Name, UnitType, ParentId, IsCentralDocHub, RoleDescription)
         VALUES (@code, @name, @type, @pid, @hub, @desc)`,
        { code: d.code, name: d.name, type: d.type, pid, hub: d.hub, desc: d.desc }
      );
    } else if (d.hub) {
      await db.query(
        `UPDATE dbo.Departments SET IsCentralDocHub = 1, RoleDescription = COALESCE(RoleDescription, @desc) WHERE Code = @code`,
        { code: d.code, desc: d.desc }
      );
    }
  }

  // 4. Users
  const adminHash = await bcrypt.hash('Admin@QNU2026', 10);
  const staffHash = await bcrypt.hash('Qnu@2026', 10);

  const users = [
    {
      staffCode: 'QNU-AD001',
      username: 'admin',
      hash: adminHash,
      fullName: 'Quản trị hệ thống QNU',
      email: 'admin@qnu.edu.vn',
      phone: '+842563846156',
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
      phone: '+84914100201',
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
      phone: '+84914100202',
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
      phone: '+84914100203',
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
      phone: '+84914100204',
      position: 'Chuyên viên Đào tạo',
      deptCode: 'PDT',
      roleCode: 'CHUYEN_VIEN',
      mustChange: true,
      emailVerified: false,
      phoneVerified: false,
    },
  ];

  for (const u of users) {
    const existing = await db.query(
      `SELECT UserId FROM dbo.Users WHERE Username = @username OR StaffCode = @staffCode`,
      { username: u.username, staffCode: u.staffCode }
    );
    let did = null;
    const dRes = await db.query(`SELECT TOP 1 DepartmentId FROM dbo.Departments WHERE Code = @deptCode`, { deptCode: u.deptCode });
    did = dRes.recordset[0]?.DepartmentId || null;

    if (existing.recordset.length === 0) {
      const insU = await db.query(
        `INSERT INTO dbo.Users (
           StaffCode, Username, PasswordHash, FullName, Email, Phone,
           EmailVerified, PhoneVerified, Position, DepartmentId, RoleCode,
           AccountStatus, MustChangePassword, IsActive
         )
         OUTPUT INSERTED.UserId
         VALUES (
           @staffCode, @username, @hash, @fullName, @email, @phone,
           @emailVerified, @phoneVerified, @position, @did, @roleCode,
           @accStatus, @mustChange, 1
         )`,
        {
          ...u,
          did,
          accStatus: u.mustChange ? 'PENDING_ACTIVATION' : 'ACTIVE',
        }
      );
      const uid = insU.recordset[0].UserId;
      await db.query(`INSERT INTO dbo.UserRoles (UserId, RoleCode, AssignedBy) VALUES (@uid, @roleCode, @uid)`, {
        uid,
        roleCode: u.roleCode,
      });
    }

    const regHit = await db.query(`SELECT StaffCode FROM dbo.StaffRegistry WHERE StaffCode = @code`, { code: u.staffCode });
    if (regHit.recordset.length === 0) {
      await db.query(
        `INSERT INTO dbo.StaffRegistry (StaffCode, FullName, DepartmentId, Position, OfficialEmail, OfficialPhone, IsEligible)
         VALUES (@code, @name, @did, @pos, @email, @phone, 1)`,
        { code: u.staffCode, name: u.fullName, did, pos: u.position, email: u.email, phone: u.phone }
      );
    }
  }

  const extraStaff = [
    { code: 'QNU-CV003', name: 'Nguyễn Văn Hùng', dept: 'KCNTT', pos: 'Chuyên viên CNTT', email: 'hungnv@qnu.edu.vn', phone: '+84914100205' },
    { code: 'QNU-CV004', name: 'Trần Thị Lan Anh', dept: 'PDT', pos: 'Chuyên viên Khảo thí', email: 'anhttl@qnu.edu.vn', phone: '+84914100206' },
    { code: 'QNU-LD002', name: 'TS. Võ Minh Đức', dept: 'KCNTT', pos: 'Trưởng khoa CNTT', email: 'ducvm@qnu.edu.vn', phone: '+84914100207' },
  ];
  for (const s of extraStaff) {
    const regHit = await db.query(`SELECT StaffCode FROM dbo.StaffRegistry WHERE StaffCode = @code`, { code: s.code });
    if (regHit.recordset.length === 0) {
      const dRes = await db.query(`SELECT TOP 1 DepartmentId FROM dbo.Departments WHERE Code = @d`, { d: s.dept });
      await db.query(
        `INSERT INTO dbo.StaffRegistry (StaffCode, FullName, DepartmentId, Position, OfficialEmail, OfficialPhone, IsEligible)
         VALUES (@code, @name, @did, @pos, @email, @phone, 1)`,
        { code: s.code, name: s.name, did: dRes.recordset[0]?.DepartmentId || null, pos: s.pos, email: s.email, phone: s.phone }
      );
    }
  }

  await db.query(`
    UPDATE dbo.Departments
    SET HeadUserId = (SELECT TOP 1 UserId FROM dbo.Users WHERE Username = 'lanhdao_qnu')
    WHERE Code = 'BGH' AND HeadUserId IS NULL
  `);

  const yr = new Date().getFullYear();
  for (const seq of [
    { key: `INCOMING_${yr}`, prefix: `ĐẾN-${yr}/`, val: 12 },
    { key: `OUTGOING_${yr}`, prefix: '/QNU-HCTH', val: 320 },
  ]) {
    const ex = await db.query(`SELECT SequenceKey FROM dbo.DocumentSequences WHERE SequenceKey = @key`, { key: seq.key });
    if (ex.recordset.length === 0) {
      await db.query(
        `INSERT INTO dbo.DocumentSequences (SequenceKey, Prefix, LastValue) VALUES (@key, @prefix, @val)`,
        seq
      );
    }
  }

  // 5. Seed Documents & Processing Tasks & AuditLogs
  const docCountRes = await db.query('SELECT COUNT(*) AS cnt FROM dbo.Documents');
  if (Number(docCountRes.recordset[0].cnt) === 0) {
    const uRows = (await db.query('SELECT UserId, Username FROM dbo.Users')).recordset;
    const uMap = Object.fromEntries(uRows.map((x) => [x.Username, x.UserId]));
    const dRows = (await db.query('SELECT DepartmentId, Code FROM dbo.Departments')).recordset;
    const dMap = Object.fromEntries(dRows.map((x) => [x.Code, x.DepartmentId]));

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
        'THUONG', 'KHAN', 'DANG_XU_LY', @deptId, @unitId, @createdBy,
        N'Yêu cầu QNU triển khai hệ thống văn bản điện tử tích hợp ký số trước quý I/2027.',
        N'Khoa Công nghệ thông tin'
      )`,
      { deptId: dMap.PHC_TH, unitId: dMap.KCNTT, createdBy: uMap.vanthu_qnu }
    );
    const inc1Id = inc1.recordset[0].DocumentId;

    await db.query(
      `INSERT INTO dbo.DocumentStatusHistory (DocumentId, FromStatus, ToStatus, ChangedBy, Note)
       VALUES
         (@docId, NULL, 'CHO_TIEP_NHAN', @vt, N'Tiếp nhận từ trục liên thông văn bản'),
         (@docId, 'CHO_TIEP_NHAN', 'DA_TIEP_NHAN', @vt, N'Kiểm tra thể thức hợp lệ và vào sổ đến ĐẾN-2026/001'),
         (@docId, 'DA_TIEP_NHAN', 'CHO_PHAN_CONG', @vt, N'Trình Ban Giám hiệu cho ý kiến chỉ đạo'),
         (@docId, 'CHO_PHAN_CONG', 'DANG_XU_LY', @ld, N'Giao Khoa CNTT chủ trì tham mưu kế hoạch thực hiện')`,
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
        'MAT', 'HOA_TOC', 'CHO_PHAN_CONG', @deptId, @unitId, @createdBy
      )`,
      { deptId: dMap.PHC_TH, unitId: dMap.PKHCN, createdBy: uMap.vanthu_qnu }
    );

    const out1 = await db.query(
      `INSERT INTO dbo.Documents (
        Direction, DocumentNumber, Title, ContentSummary, DocumentType,
        IssuingOrg, SignerName, IssueDate, DueDate,
        Confidentiality, Urgency, Status, DepartmentId, CreatedBy, ApprovedBy, SignedBy, PublishedBy, PublishedAt, VersionLock
      )
      OUTPUT INSERTED.DocumentId
      VALUES (
        'OUTGOING', N'315/QNU-HCTH',
        N'Quy chế quản lý và sử dụng hệ thống Công văn số QNU',
        N'Ban hành quy trình tiếp nhận, luân chuyển, ký số và lưu trữ văn bản điện tử áp dụng toàn Trường Đại học Quy Nhơn.',
        N'Quyết định', N'Trường Đại học Quy Nhơn', N'PGS.TS. Trần Quốc Tuấn',
        '2026-11-21', '2026-11-30',
        'THUONG', 'THUONG', 'DA_PHAT_HANH', @deptId, @cv, @ld, @ld, @vt, SYSDATETIME(), 1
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
        'THUONG', 'KHAN', 'CHO_PHE_DUYET', @deptId, @cv
      )`,
      { deptId: dMap.PDT, cv: uMap.chuyenvien_qnu }
    );

    await db.query(
      `INSERT INTO dbo.Documents (
        Direction, IncomingNumber, DocumentNumber, Title, ContentSummary, DocumentType,
        IssuingOrg, SignerName, IssueDate, ReceivedDate,
        Confidentiality, Urgency, Status, DepartmentId, AssignedUnitId, CreatedBy,
        ArchivedAt, ArchiveBoxCode, RetentionYears, VersionLock
      )
      VALUES (
        'INCOMING', N'ĐẾN-2025/412', N'990/BGDĐT-GDĐH',
        N'Hướng dẫn tuyển sinh đại học chính quy năm 2025-2026',
        N'Hồ sơ đã hoàn thành xử lý và chuyển lưu trữ cố định tại kho văn thư năm 2025.',
        N'Hướng dẫn', N'Bộ Giáo dục và Đào tạo', N'Vụ Giáo dục Đại học',
        '2025-03-15', '2025-03-17',
        'THUONG', 'THUONG', 'LUU_TRU', @deptId, @unitId, @vt,
        '2025-09-01', N'HOP-2025-DT-04', 20, 1
      )`,
      { deptId: dMap.PHC_TH, unitId: dMap.PDT, vt: uMap.vanthu_qnu }
    );

    await db.query(
      `INSERT INTO dbo.Notifications (UserId, Type, Title, Message, RelatedEntityType, RelatedEntityId)
       VALUES
         (@cv, 'TASK_ASSIGNED', N'Nhiệm vụ mới cần xử lý', N'Bạn được giao chủ trì công văn 1420/BGDĐT-CNTT (Hạn: 10/12/2026)', 'DOCUMENT', @inc1Id),
         (@ld, 'DOC_APPROVAL', N'Văn bản chờ phê duyệt', N'Dự thảo Báo cáo tổng kết kiểm định chất lượng năm 2026 đang chờ duyệt', 'DOCUMENT', @out1Id)`,
      { cv: uMap.chuyenvien_qnu, ld: uMap.lanhdao_qnu, inc1Id, out1Id }
    );

    await logAudit({
      user: { userId: uMap.admin, username: 'admin', roleCode: 'ADMIN' },
      action: 'SYSTEM_INIT',
      entityType: 'SYSTEM',
      entityId: '#1',
      details: 'Khởi tạo hệ thống quản lý văn bản Công văn số QNU (dữ liệu mẫu chuẩn hóa).',
      severity: 'INFO',
    });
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
