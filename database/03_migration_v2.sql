-- ============================================================================
-- MIGRATION V2 - HỆ THỐNG CÔNG VĂN SỐ QNU (SQL Server 2022)
-- Bảo toàn toàn bộ dữ liệu hiện có, nâng cấp schema & ràng buộc toàn vẹn.
-- ============================================================================
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
GO

USE [CongVanSoQNU];
GO

-- 1. Bảng danh sách nhân sự chính thức QNU để đối chiếu mã cán bộ khi cấp tài khoản
IF OBJECT_ID(N'dbo.StaffRegistry', N'U') IS NULL
CREATE TABLE dbo.StaffRegistry (
    StaffCode NVARCHAR(30) PRIMARY KEY,
    FullName NVARCHAR(150) NOT NULL,
    DepartmentId INT NULL FOREIGN KEY REFERENCES dbo.Departments(DepartmentId),
    Position NVARCHAR(120) NULL,
    OfficialEmail NVARCHAR(150) NULL,
    OfficialPhone NVARCHAR(20) NULL,
    IsEligible BIT NOT NULL DEFAULT 1,
    CreatedAt DATETIME2 NOT NULL DEFAULT SYSDATETIME()
);
GO

-- Đồng bộ nhân sự từ Users hiện có vào StaffRegistry + bổ sung mẫu nhân sự chờ cấp tài khoản
INSERT INTO dbo.StaffRegistry (StaffCode, FullName, DepartmentId, Position, OfficialEmail, OfficialPhone, IsEligible)
SELECT u.StaffCode, u.FullName, u.DepartmentId, u.Position, u.Email, u.Phone, 1
FROM dbo.Users u
WHERE NOT EXISTS (SELECT 1 FROM dbo.StaffRegistry s WHERE s.StaffCode = u.StaffCode);
GO

IF NOT EXISTS (SELECT 1 FROM dbo.StaffRegistry WHERE StaffCode = 'QNU-CV003')
BEGIN
    DECLARE @kcntt INT = (SELECT TOP 1 DepartmentId FROM dbo.Departments WHERE Code = 'KCNTT');
    DECLARE @pdt INT = (SELECT TOP 1 DepartmentId FROM dbo.Departments WHERE Code = 'PDT');
    INSERT INTO dbo.StaffRegistry (StaffCode, FullName, DepartmentId, Position, OfficialEmail, OfficialPhone, IsEligible)
    VALUES
      ('QNU-CV003', N'Nguyễn Văn Hùng', @kcntt, N'Chuyên viên CNTT', 'hungnv@qnu.edu.vn', '+84914100205', 1),
      ('QNU-CV004', N'Trần Thị Lan Anh', @pdt, N'Chuyên viên Khảo thí', 'anhttl@qnu.edu.vn', '+84914100206', 1),
      ('QNU-LD002', N'TS. Võ Minh Đức', @kcntt, N'Trưởng khoa CNTT', 'ducvm@qnu.edu.vn', '+84914100207', 1);
END
GO

-- 2. Mở rộng bảng Users (AccountStatus, E.164 Phone, TOTP, Activation token, PasswordChangedAt)
IF COL_LENGTH('dbo.Users', 'AccountStatus') IS NULL
    ALTER TABLE dbo.Users ADD AccountStatus NVARCHAR(30) NOT NULL CONSTRAINT DF_Users_AccountStatus DEFAULT 'ACTIVE';
IF COL_LENGTH('dbo.Users', 'TotpSecret') IS NULL
    ALTER TABLE dbo.Users ADD TotpSecret NVARCHAR(100) NULL;
IF COL_LENGTH('dbo.Users', 'ActivationTokenHash') IS NULL
    ALTER TABLE dbo.Users ADD ActivationTokenHash NVARCHAR(255) NULL;
IF COL_LENGTH('dbo.Users', 'ActivationExpiresAt') IS NULL
    ALTER TABLE dbo.Users ADD ActivationExpiresAt DATETIME2 NULL;
IF COL_LENGTH('dbo.Users', 'PasswordChangedAt') IS NULL
    ALTER TABLE dbo.Users ADD PasswordChangedAt DATETIME2 NULL;
GO

-- Chuẩn hóa số điện thoại hiện có sang E.164 (+84...) và đồng bộ AccountStatus
UPDATE dbo.Users
SET Phone = CASE
    WHEN Phone LIKE '0%' THEN '+84' + SUBSTRING(Phone, 2, LEN(Phone))
    WHEN Phone LIKE '84%' AND Phone NOT LIKE '+%' THEN '+' + Phone
    ELSE Phone
END,
AccountStatus = CASE
    WHEN IsActive = 0 THEN 'DISABLED'
    WHEN LockedUntil IS NOT NULL AND LockedUntil > SYSDATETIME() THEN 'LOCKED'
    ELSE 'ACTIVE'
END;
GO

-- 3. Mở rộng Permissions & RolePermissions đầy đủ
DECLARE @newPerms TABLE (Code NVARCHAR(80), Mod NVARCHAR(50), Descr NVARCHAR(250));
INSERT INTO @newPerms VALUES
('SYSTEM_CONFIG', 'ADMIN', N'Quản lý cấu hình dùng chung và danh mục độ khẩn/độ mật'),
('BACKUP_MANAGE', 'ADMIN', N'Sao lưu và kiểm thử phục hồi cơ sở dữ liệu'),
('SESSION_MANAGE_ALL', 'ADMIN', N'Giám sát và thu hồi phiên đăng nhập toàn hệ thống'),
('DOC_RECALL', 'DOCUMENTS', N'Thu hồi / đính chính văn bản đã phát hành'),
('TASK_HANDLE', 'TASKS', N'Tiếp nhận, cập nhật tiến độ và báo cáo kết quả nhiệm vụ'),
('DELEGATE_AUTHORITY', 'TASKS', N'Ủy quyền chỉ đạo, phê duyệt có thời hạn');

INSERT INTO dbo.Permissions (Code, Module, Description)
SELECT np.Code, np.Mod, np.Descr
FROM @newPerms np
WHERE NOT EXISTS (SELECT 1 FROM dbo.Permissions p WHERE p.Code = np.Code);
GO

-- Ánh xạ chuẩn Ma trận phân quyền (Section III.1) vào RolePermissions
DELETE FROM dbo.RolePermissions;
INSERT INTO dbo.RolePermissions (RoleId, PermissionId)
SELECT r.RoleId, p.PermissionId
FROM dbo.Roles r
JOIN dbo.Permissions p ON (
    (r.Code = 'ADMIN' AND p.Code IN ('AUDIT_VIEW', 'USER_MANAGE', 'DEPT_MANAGE', 'SECURITY_MANAGE', 'SYSTEM_CONFIG', 'BACKUP_MANAGE', 'SESSION_MANAGE_ALL'))
    OR (r.Code = 'VAN_THU' AND p.Code IN ('DOC_INCOMING_REGISTER', 'DOC_OUTGOING_DRAFT', 'DOC_PUBLISH', 'DOC_ARCHIVE', 'DOC_RECALL'))
    OR (r.Code = 'LANH_DAO' AND p.Code IN ('DOC_ASSIGN', 'DOC_APPROVE_SIGN', 'TASK_HANDLE', 'DELEGATE_AUTHORITY'))
    OR (r.Code = 'CHUYEN_VIEN' AND p.Code IN ('DOC_OUTGOING_DRAFT', 'TASK_HANDLE'))
);
GO

-- 4. Bảng cấp số nguyên tử (thay thế COUNT + 1)
IF OBJECT_ID(N'dbo.DocumentSequences', N'U') IS NULL
CREATE TABLE dbo.DocumentSequences (
    SequenceKey NVARCHAR(50) PRIMARY KEY,
    Prefix NVARCHAR(30) NOT NULL,
    LastValue INT NOT NULL DEFAULT 0,
    UpdatedAt DATETIME2 NOT NULL DEFAULT SYSDATETIME()
);
GO

DECLARE @yr INT = YEAR(GETDATE());
DECLARE @inKey NVARCHAR(50) = CONCAT('INCOMING_', @yr);
DECLARE @outKey NVARCHAR(50) = CONCAT('OUTGOING_', @yr);
IF NOT EXISTS (SELECT 1 FROM dbo.DocumentSequences WHERE SequenceKey = @inKey)
BEGIN
    DECLARE @inCnt INT = (SELECT COUNT(*) FROM dbo.Documents WHERE Direction = 'INCOMING' AND YEAR(CreatedAt) = @yr);
    INSERT INTO dbo.DocumentSequences (SequenceKey, Prefix, LastValue) VALUES (@inKey, CONCAT(N'ĐẾN-', @yr, N'/'), @inCnt + 10);
END
IF NOT EXISTS (SELECT 1 FROM dbo.DocumentSequences WHERE SequenceKey = @outKey)
BEGIN
    DECLARE @outCnt INT = (SELECT COUNT(*) FROM dbo.Documents WHERE Direction = 'OUTGOING' AND YEAR(CreatedAt) = @yr);
    INSERT INTO dbo.DocumentSequences (SequenceKey, Prefix, LastValue) VALUES (@outKey, N'/QNU-HCTH', @outCnt + 320);
END
GO

-- 5. Nâng cấp bảng Documents (RowVersion, ApprovalLevel, Recall, CategoryField, trạng thái chuẩn hóa)
IF COL_LENGTH('dbo.Documents', 'CategoryField') IS NULL
    ALTER TABLE dbo.Documents ADD CategoryField NVARCHAR(120) NULL;
IF COL_LENGTH('dbo.Documents', 'VersionLock') IS NULL
    ALTER TABLE dbo.Documents ADD VersionLock BIT NOT NULL CONSTRAINT DF_Docs_VersionLock DEFAULT 0;
IF COL_LENGTH('dbo.Documents', 'ApprovalLevelRequired') IS NULL
    ALTER TABLE dbo.Documents ADD ApprovalLevelRequired INT NOT NULL CONSTRAINT DF_Docs_AppReq DEFAULT 1;
IF COL_LENGTH('dbo.Documents', 'CurrentApprovalLevel') IS NULL
    ALTER TABLE dbo.Documents ADD CurrentApprovalLevel INT NOT NULL CONSTRAINT DF_Docs_AppCur DEFAULT 0;
IF COL_LENGTH('dbo.Documents', 'RecallReason') IS NULL
    ALTER TABLE dbo.Documents ADD RecallReason NVARCHAR(500) NULL;
IF COL_LENGTH('dbo.Documents', 'RecalledAt') IS NULL
    ALTER TABLE dbo.Documents ADD RecalledAt DATETIME2 NULL;
IF COL_LENGTH('dbo.Documents', 'ReplacedByDocumentId') IS NULL
    ALTER TABLE dbo.Documents ADD ReplacedByDocumentId INT NULL;
IF COL_LENGTH('dbo.Documents', 'RowVer') IS NULL
    ALTER TABLE dbo.Documents ADD RowVer ROWVERSION;
GO

-- Mở rộng CHECK constraint cho Urgency (thêm THUONG_KHAN) và Confidentiality (thêm TUYET_MAT)
DECLARE @urgCon NVARCHAR(200) = (
    SELECT cc.name FROM sys.check_constraints cc
    WHERE cc.parent_object_id = OBJECT_ID('dbo.Documents') AND cc.definition LIKE '%HOA_TOC%'
);
IF @urgCon IS NOT NULL EXEC('ALTER TABLE dbo.Documents DROP CONSTRAINT [' + @urgCon + ']');
ALTER TABLE dbo.Documents ADD CONSTRAINT CK_Documents_Urgency CHECK (Urgency IN ('THUONG', 'KHAN', 'THUONG_KHAN', 'HOA_TOC'));
GO

DECLARE @confCon NVARCHAR(200) = (
    SELECT cc.name FROM sys.check_constraints cc
    WHERE cc.parent_object_id = OBJECT_ID('dbo.Documents') AND cc.definition LIKE '%TOI_MAT%'
);
IF @confCon IS NOT NULL EXEC('ALTER TABLE dbo.Documents DROP CONSTRAINT [' + @confCon + ']');
ALTER TABLE dbo.Documents ADD CONSTRAINT CK_Documents_Confidentiality CHECK (Confidentiality IN ('THUONG', 'MAT', 'TOI_MAT', 'TUYET_MAT'));
GO

-- Đồng nhất mã trạng thái chuẩn (Section III.4 & III.5) trên dữ liệu đang có
UPDATE dbo.Documents SET Status = CASE Status
    WHEN N'Chờ tiếp nhận' THEN 'CHO_TIEP_NHAN'
    WHEN N'Đã tiếp nhận' THEN 'DA_TIEP_NHAN'
    WHEN N'Chờ phân công' THEN 'CHO_PHAN_CONG'
    WHEN N'Đang xử lý' THEN 'DANG_XU_LY'
    WHEN N'Chờ xác nhận kết quả' THEN 'CHO_XAC_NHAN'
    WHEN N'Yêu cầu xử lý lại' THEN 'YEU_CAU_XU_LY_LAI'
    WHEN N'Đã hoàn thành' THEN 'DA_HOAN_THANH'
    WHEN N'Bản dự thảo' THEN 'DU_THAO'
    WHEN N'Chờ phê duyệt' THEN 'CHO_PHE_DUYET'
    WHEN N'Yêu cầu chỉnh sửa' THEN 'YEU_CAU_CHINH_SUA'
    WHEN N'Đã phê duyệt' THEN 'DA_PHE_DUYET'
    WHEN N'Chờ ký số' THEN 'CHO_KY_SO'
    WHEN N'Đã ký' THEN 'DA_KY'
    WHEN N'Chờ phát hành' THEN 'CHO_PHAT_HANH'
    WHEN N'Đã phát hành' THEN 'DA_PHAT_HANH'
    WHEN N'Đã lưu trữ' THEN 'LUU_TRU'
    ELSE Status
END;
GO

-- Chuẩn hóa các trạng thái trong DocumentStatusHistory
UPDATE dbo.DocumentStatusHistory SET
FromStatus = CASE FromStatus
    WHEN N'Chờ tiếp nhận' THEN 'CHO_TIEP_NHAN' WHEN N'Đã tiếp nhận' THEN 'DA_TIEP_NHAN'
    WHEN N'Chờ phân công' THEN 'CHO_PHAN_CONG' WHEN N'Đang xử lý' THEN 'DANG_XU_LY'
    WHEN N'Chờ xác nhận kết quả' THEN 'CHO_XAC_NHAN' WHEN N'Yêu cầu xử lý lại' THEN 'YEU_CAU_XU_LY_LAI'
    WHEN N'Đã hoàn thành' THEN 'DA_HOAN_THANH' WHEN N'Bản dự thảo' THEN 'DU_THAO'
    WHEN N'Chờ phê duyệt' THEN 'CHO_PHE_DUYET' WHEN N'Yêu cầu chỉnh sửa' THEN 'YEU_CAU_CHINH_SUA'
    WHEN N'Đã phê duyệt' THEN 'DA_PHE_DUYET' WHEN N'Chờ ký số' THEN 'CHO_KY_SO'
    WHEN N'Đã ký' THEN 'DA_KY' WHEN N'Chờ phát hành' THEN 'CHO_PHAT_HANH'
    WHEN N'Đã phát hành' THEN 'DA_PHAT_HANH' WHEN N'Đã lưu trữ' THEN 'LUU_TRU' ELSE FromStatus END,
ToStatus = CASE ToStatus
    WHEN N'Chờ tiếp nhận' THEN 'CHO_TIEP_NHAN' WHEN N'Đã tiếp nhận' THEN 'DA_TIEP_NHAN'
    WHEN N'Chờ phân công' THEN 'CHO_PHAN_CONG' WHEN N'Đang xử lý' THEN 'DANG_XU_LY'
    WHEN N'Chờ xác nhận kết quả' THEN 'CHO_XAC_NHAN' WHEN N'Yêu cầu xử lý lại' THEN 'YEU_CAU_XU_LY_LAI'
    WHEN N'Đã hoàn thành' THEN 'DA_HOAN_THANH' WHEN N'Bản dự thảo' THEN 'DU_THAO'
    WHEN N'Chờ phê duyệt' THEN 'CHO_PHE_DUYET' WHEN N'Yêu cầu chỉnh sửa' THEN 'YEU_CAU_CHINH_SUA'
    WHEN N'Đã phê duyệt' THEN 'DA_PHE_DUYET' WHEN N'Chờ ký số' THEN 'CHO_KY_SO'
    WHEN N'Đã ký' THEN 'DA_KY' WHEN N'Chờ phát hành' THEN 'CHO_PHAT_HANH'
    WHEN N'Đã phát hành' THEN 'DA_PHAT_HANH' WHEN N'Đã lưu trữ' THEN 'LUU_TRU' ELSE ToStatus END;
GO

-- Đồng bộ trạng thái CHO_DUYET_KQ -> CHO_XAC_NHAN trong DocumentProcessing (Section III.6)
UPDATE dbo.DocumentProcessing SET Status = 'CHO_XAC_NHAN' WHERE Status = 'CHO_DUYET_KQ';
UPDATE dbo.DocumentProcessing SET Status = 'DA_HOAN_THANH' WHERE Status = 'HOAN_THANH';
GO

IF COL_LENGTH('dbo.DocumentProcessing', 'RowVer') IS NULL
    ALTER TABLE dbo.DocumentProcessing ADD RowVer ROWVERSION;
GO

-- Ràng buộc chống trùng số đến & số hiệu văn bản chính thức
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_Documents_IncomingNumber' AND object_id = OBJECT_ID('dbo.Documents'))
    CREATE UNIQUE INDEX UX_Documents_IncomingNumber ON dbo.Documents(IncomingNumber)
    WHERE Direction = 'INCOMING' AND IncomingNumber IS NOT NULL AND IsDeleted = 0;
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_Documents_OfficialOutgoingNumber' AND object_id = OBJECT_ID('dbo.Documents'))
    CREATE UNIQUE INDEX UX_Documents_OfficialOutgoingNumber ON dbo.Documents(DocumentNumber)
    WHERE Direction = 'OUTGOING' AND Status IN ('DA_PHAT_HANH', 'LUU_TRU') AND DocumentNumber IS NOT NULL AND IsDeleted = 0;
GO

-- 6. Nâng cấp DocumentSignatures (Chữ ký số RSA-SHA256 thực tế, không lưu private key)
ALTER TABLE dbo.DocumentSignatures ALTER COLUMN SignatureHash NVARCHAR(MAX) NOT NULL;
IF COL_LENGTH('dbo.DocumentSignatures', 'Algorithm') IS NULL
    ALTER TABLE dbo.DocumentSignatures ADD Algorithm NVARCHAR(40) NOT NULL CONSTRAINT DF_DocSig_Alg DEFAULT 'RSA-SHA256';
IF COL_LENGTH('dbo.DocumentSignatures', 'PublicKeyPem') IS NULL
    ALTER TABLE dbo.DocumentSignatures ADD PublicKeyPem NVARCHAR(MAX) NULL;
IF COL_LENGTH('dbo.DocumentSignatures', 'SignedDigest') IS NULL
    ALTER TABLE dbo.DocumentSignatures ADD SignedDigest NVARCHAR(128) NULL;
IF COL_LENGTH('dbo.DocumentSignatures', 'VersionNumber') IS NULL
    ALTER TABLE dbo.DocumentSignatures ADD VersionNumber INT NOT NULL CONSTRAINT DF_DocSig_Ver DEFAULT 1;
GO

-- 7. Lịch sử phân công lại & gia hạn nhiệm vụ (Section II.9)
IF OBJECT_ID(N'dbo.DocumentProcessingHistory', N'U') IS NULL
CREATE TABLE dbo.DocumentProcessingHistory (
    HistoryId INT IDENTITY(1,1) PRIMARY KEY,
    TaskId INT NOT NULL FOREIGN KEY REFERENCES dbo.DocumentProcessing(TaskId),
    ActionType NVARCHAR(40) NOT NULL, -- ASSIGN, REASSIGN, EXTENSION_REQ, EXTENSION_DECISION, RETURN, CANCEL
    OldAssigneeId INT NULL FOREIGN KEY REFERENCES dbo.Users(UserId),
    NewAssigneeId INT NULL FOREIGN KEY REFERENCES dbo.Users(UserId),
    OldDueDate DATE NULL,
    NewDueDate DATE NULL,
    Reason NVARCHAR(500) NULL,
    ChangedBy INT NOT NULL FOREIGN KEY REFERENCES dbo.Users(UserId),
    ChangedAt DATETIME2 NOT NULL DEFAULT SYSDATETIME()
);
GO

-- 8. Mẫu văn bản hành chính, Ủy quyền Lãnh đạo, Cấu hình hệ thống & Sao lưu
IF OBJECT_ID(N'dbo.DocumentTemplates', N'U') IS NULL
CREATE TABLE dbo.DocumentTemplates (
    TemplateId INT IDENTITY(1,1) PRIMARY KEY,
    Code NVARCHAR(40) NOT NULL UNIQUE,
    Name NVARCHAR(200) NOT NULL,
    DocumentType NVARCHAR(80) NOT NULL,
    TitleTemplate NVARCHAR(300) NOT NULL,
    BodyTemplate NVARCHAR(MAX) NOT NULL,
    IsActive BIT NOT NULL DEFAULT 1,
    CreatedBy INT NULL FOREIGN KEY REFERENCES dbo.Users(UserId),
    CreatedAt DATETIME2 NOT NULL DEFAULT SYSDATETIME()
);
GO

IF NOT EXISTS (SELECT 1 FROM dbo.DocumentTemplates)
BEGIN
    INSERT INTO dbo.DocumentTemplates (Code, Name, DocumentType, TitleTemplate, BodyTemplate)
    VALUES
      ('CV_HANH_CHINH', N'Công văn hành chính chuẩn QNU', N'Công văn',
       N'V/v [Nội dung chính của công văn]',
       N'Kính gửi: [Cơ quan/Đơn vị nhận]\n\nThực hiện chỉ đạo của Ban Giám hiệu Trường Đại học Quy Nhơn về [căn cứ], Nhà trường trân trọng đề nghị Quý đơn vị phối hợp thực hiện các nội dung sau:\n1. ...\n2. ...\n\nTrân trọng.'),
      ('TO_TRINH', N'Tờ trình phê duyệt kế hoạch/kinh phí', N'Tờ trình',
       N'Tờ trình V/v [Tên kế hoạch/đề xuất]',
       N'Kính gửi: Ban Giám hiệu Trường Đại học Quy Nhơn\n\nCăn cứ nhu cầu thực tế tại đơn vị, [Tên đơn vị] kính trình Ban Giám hiệu xem xét phê duyệt:\n- Mục tiêu:\n- Nội dung thực hiện:\n- Thời gian và dự kiến kết quả:\n\nKính trình Ban Giám hiệu xem xét, quyết định.'),
      ('BAO_CAO', N'Báo cáo kết quả thực hiện nhiệm vụ', N'Báo cáo',
       N'Báo cáo kết quả [Tên nhiệm vụ/chuyên đề]',
       N'1. Tình hình triển khai:\n2. Kết quả đạt được:\n3. Hạn chế và đề xuất kiến nghị:');
END
GO

IF OBJECT_ID(N'dbo.Delegations', N'U') IS NULL
CREATE TABLE dbo.Delegations (
    DelegationId INT IDENTITY(1,1) PRIMARY KEY,
    FromUserId INT NOT NULL FOREIGN KEY REFERENCES dbo.Users(UserId),
    ToUserId INT NOT NULL FOREIGN KEY REFERENCES dbo.Users(UserId),
    ScopeDepartmentId INT NULL FOREIGN KEY REFERENCES dbo.Departments(DepartmentId),
    PermissionsCsv NVARCHAR(300) NOT NULL DEFAULT 'DOC_ASSIGN,DOC_APPROVE_SIGN',
    StartDate DATETIME2 NOT NULL,
    EndDate DATETIME2 NOT NULL,
    Reason NVARCHAR(400) NOT NULL,
    IsActive BIT NOT NULL DEFAULT 1,
    CreatedAt DATETIME2 NOT NULL DEFAULT SYSDATETIME()
);
GO

IF OBJECT_ID(N'dbo.SystemConfigs', N'U') IS NULL
CREATE TABLE dbo.SystemConfigs (
    ConfigKey NVARCHAR(80) PRIMARY KEY,
    ConfigGroup NVARCHAR(50) NOT NULL,
    ConfigValue NVARCHAR(1000) NOT NULL,
    Description NVARCHAR(300) NULL,
    UpdatedBy INT NULL FOREIGN KEY REFERENCES dbo.Users(UserId),
    UpdatedAt DATETIME2 NOT NULL DEFAULT SYSDATETIME()
);
GO

IF NOT EXISTS (SELECT 1 FROM dbo.SystemConfigs)
BEGIN
    INSERT INTO dbo.SystemConfigs (ConfigKey, ConfigGroup, ConfigValue, Description) VALUES
    ('SECURITY.MAX_FAILED_LOGINS', 'SECURITY', '5', N'Số lần đăng nhập sai tối đa trước khi khóa tạm 15 phút'),
    ('SECURITY.LOCKOUT_MINUTES', 'SECURITY', '15', N'Thời gian khóa tạm thời khi vượt ngưỡng đăng nhập sai'),
    ('SECURITY.REQUIRE_MFA_HIGH_ROLES', 'SECURITY', 'false', N'Bắt buộc bật MFA TOTP với tài khoản ADMIN và LANH_DAO'),
    ('UPLOAD.MAX_FILE_MB', 'STORAGE', '15', N'Dung lượng tối đa mỗi tệp đính kèm (MB)'),
    ('CATALOG.URGENCY', 'CATALOG', N'THUONG:Thường,KHAN:Khẩn,THUONG_KHAN:Thượng khẩn,HOA_TOC:Hỏa tốc', N'Danh mục độ khẩn thống nhất'),
    ('CATALOG.CONFIDENTIALITY', 'CATALOG', N'THUONG:Thường,MAT:Mật,TOI_MAT:Tối mật,TUYET_MAT:Tuyệt mật', N'Danh mục độ mật thống nhất');
END
GO

IF OBJECT_ID(N'dbo.BackupRecords', N'U') IS NULL
CREATE TABLE dbo.BackupRecords (
    BackupId INT IDENTITY(1,1) PRIMARY KEY,
    BackupType NVARCHAR(30) NOT NULL, -- FULL_DB, ATTACHMENTS, AUDIT_ARCHIVE
    FilePath NVARCHAR(500) NOT NULL,
    SizeBytes BIGINT NULL,
    Sha256Hash NVARCHAR(64) NULL,
    Status NVARCHAR(30) NOT NULL DEFAULT 'COMPLETED',
    CreatedBy INT NULL FOREIGN KEY REFERENCES dbo.Users(UserId),
    VerifiedAt DATETIME2 NULL,
    CreatedAt DATETIME2 NOT NULL DEFAULT SYSDATETIME()
);
GO

-- 9. AuditLogs: Tamper-evident hash chain + Chặn UPDATE/DELETE ở mức Database
IF COL_LENGTH('dbo.AuditLogs', 'PrevHash') IS NULL
    ALTER TABLE dbo.AuditLogs ADD PrevHash NVARCHAR(64) NULL;
IF COL_LENGTH('dbo.AuditLogs', 'EntryHash') IS NULL
    ALTER TABLE dbo.AuditLogs ADD EntryHash NVARCHAR(64) NULL;
GO

IF OBJECT_ID(N'dbo.TR_AuditLogs_Immutable', N'TR') IS NOT NULL
    DROP TRIGGER dbo.TR_AuditLogs_Immutable;
GO

CREATE TRIGGER dbo.TR_AuditLogs_Immutable
ON dbo.AuditLogs
INSTEAD OF UPDATE, DELETE
AS
BEGIN
    RAISERROR (N'Bảng AuditLogs là nhật ký bất biến (append-only), nghiêm cấm chỉnh sửa hoặc xóa bản ghi.', 16, 1);
END;
GO
