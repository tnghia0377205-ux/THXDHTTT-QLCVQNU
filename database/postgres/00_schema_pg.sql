-- ============================================================================
-- HỆ THỐNG CÔNG VĂN SỐ QNU - POSTGRESQL SCHEMA (Cloud: Neon / Supabase / Render)
-- Đồng bộ hoàn chỉnh từ 01_schema.sql + 03_migration_v2.sql + 05_migration_v3.sql
-- ============================================================================

CREATE TABLE IF NOT EXISTS SchemaMigrations (
    FileName VARCHAR(150) PRIMARY KEY,
    Checksum CHAR(64) NOT NULL,
    AppliedAt TIMESTAMP NOT NULL DEFAULT NOW()
);

-- 1. Roles & Permissions
CREATE TABLE IF NOT EXISTS Roles (
    RoleId SERIAL PRIMARY KEY,
    Code VARCHAR(30) NOT NULL UNIQUE,
    Name VARCHAR(100) NOT NULL,
    Description VARCHAR(300) NULL
);

CREATE TABLE IF NOT EXISTS Permissions (
    PermissionId SERIAL PRIMARY KEY,
    Code VARCHAR(80) NOT NULL UNIQUE,
    Module VARCHAR(50) NOT NULL,
    Description VARCHAR(250) NULL
);

CREATE TABLE IF NOT EXISTS RolePermissions (
    RoleId INT NOT NULL REFERENCES Roles(RoleId),
    PermissionId INT NOT NULL REFERENCES Permissions(PermissionId),
    PRIMARY KEY (RoleId, PermissionId)
);

-- 2. Departments
CREATE TABLE IF NOT EXISTS Departments (
    DepartmentId SERIAL PRIMARY KEY,
    Code VARCHAR(30) NOT NULL UNIQUE,
    Name VARCHAR(200) NOT NULL,
    UnitType VARCHAR(50) NOT NULL DEFAULT 'Phòng ban',
    ParentId INT NULL REFERENCES Departments(DepartmentId),
    HeadUserId INT NULL,
    IsActive BOOLEAN NOT NULL DEFAULT TRUE,
    IsCentralDocHub BOOLEAN NOT NULL DEFAULT FALSE,
    RoleDescription VARCHAR(300) NULL,
    MergedIntoDepartmentId INT NULL REFERENCES Departments(DepartmentId),
    CreatedAt TIMESTAMP NOT NULL DEFAULT NOW(),
    UpdatedAt TIMESTAMP NOT NULL DEFAULT NOW()
);

-- 3. StaffRegistry
CREATE TABLE IF NOT EXISTS StaffRegistry (
    StaffCode VARCHAR(30) PRIMARY KEY,
    FullName VARCHAR(150) NOT NULL,
    DepartmentId INT NULL REFERENCES Departments(DepartmentId),
    Position VARCHAR(120) NULL,
    OfficialEmail VARCHAR(150) NULL,
    OfficialPhone VARCHAR(20) NULL,
    IsEligible BOOLEAN NOT NULL DEFAULT TRUE,
    CreatedAt TIMESTAMP NOT NULL DEFAULT NOW()
);

-- 4. Users
CREATE TABLE IF NOT EXISTS Users (
    UserId SERIAL PRIMARY KEY,
    StaffCode VARCHAR(30) NOT NULL,
    Username VARCHAR(60) NOT NULL,
    PasswordHash VARCHAR(255) NOT NULL,
    FullName VARCHAR(150) NOT NULL,
    Email VARCHAR(150) NOT NULL,
    Phone VARCHAR(20) NOT NULL,
    EmailVerified BOOLEAN NOT NULL DEFAULT FALSE,
    PhoneVerified BOOLEAN NOT NULL DEFAULT FALSE,
    Position VARCHAR(120) NULL,
    DepartmentId INT NULL REFERENCES Departments(DepartmentId),
    RoleCode VARCHAR(30) NOT NULL REFERENCES Roles(Code),
    AccountStatus VARCHAR(30) NOT NULL DEFAULT 'ACTIVE',
    MfaEnabled BOOLEAN NOT NULL DEFAULT FALSE,
    MfaSecret VARCHAR(100) NULL,
    TotpSecret VARCHAR(100) NULL,
    ActivationTokenHash VARCHAR(255) NULL,
    ActivationExpiresAt TIMESTAMP NULL,
    MustChangePassword BOOLEAN NOT NULL DEFAULT TRUE,
    PasswordChangedAt TIMESTAMP NULL,
    FailedLoginAttempts INT NOT NULL DEFAULT 0,
    LockedUntil TIMESTAMP NULL,
    IsActive BOOLEAN NOT NULL DEFAULT TRUE,
    LastLoginAt TIMESTAMP NULL,
    CreatedAt TIMESTAMP NOT NULL DEFAULT NOW(),
    UpdatedAt TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS UX_Users_StaffCode ON Users(UPPER(StaffCode));
CREATE UNIQUE INDEX IF NOT EXISTS UX_Users_Username ON Users(LOWER(Username));
CREATE UNIQUE INDEX IF NOT EXISTS UX_Users_Email ON Users(LOWER(Email));
CREATE UNIQUE INDEX IF NOT EXISTS UX_Users_Phone ON Users(Phone);

CREATE TABLE IF NOT EXISTS UserRoles (
    UserId INT NOT NULL REFERENCES Users(UserId),
    RoleCode VARCHAR(30) NOT NULL REFERENCES Roles(Code),
    AssignedBy INT NULL REFERENCES Users(UserId),
    AssignedAt TIMESTAMP NOT NULL DEFAULT NOW(),
    PRIMARY KEY (UserId, RoleCode)
);

CREATE TABLE IF NOT EXISTS DepartmentHistory (
    HistoryId SERIAL PRIMARY KEY,
    UserId INT NOT NULL REFERENCES Users(UserId),
    OldDepartmentId INT NULL REFERENCES Departments(DepartmentId),
    NewDepartmentId INT NULL REFERENCES Departments(DepartmentId),
    OldPosition VARCHAR(120) NULL,
    NewPosition VARCHAR(120) NULL,
    OldRoleCode VARCHAR(30) NULL,
    NewRoleCode VARCHAR(30) NULL,
    Reason VARCHAR(300) NULL,
    ChangedBy INT NULL REFERENCES Users(UserId),
    ChangedAt TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS UserSessions (
    SessionId VARCHAR(64) PRIMARY KEY,
    UserId INT NOT NULL REFERENCES Users(UserId),
    RefreshTokenHash VARCHAR(255) NOT NULL,
    DeviceInfo VARCHAR(300) NULL,
    IpAddress VARCHAR(64) NULL,
    IsRevoked BOOLEAN NOT NULL DEFAULT FALSE,
    ExpiresAt TIMESTAMP NOT NULL,
    CreatedAt TIMESTAMP NOT NULL DEFAULT NOW(),
    LastUsedAt TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS IdentityVerifications (
    VerificationId SERIAL PRIMARY KEY,
    UserId INT NOT NULL REFERENCES Users(UserId),
    Channel VARCHAR(20) NOT NULL,
    Target VARCHAR(150) NOT NULL,
    CodeHash VARCHAR(255) NOT NULL,
    ExpiresAt TIMESTAMP NOT NULL,
    VerifiedAt TIMESTAMP NULL,
    CreatedAt TIMESTAMP NOT NULL DEFAULT NOW()
);

-- 5. DocumentSequences & Documents
CREATE TABLE IF NOT EXISTS DocumentSequences (
    SequenceKey VARCHAR(50) PRIMARY KEY,
    Prefix VARCHAR(30) NOT NULL,
    LastValue INT NOT NULL DEFAULT 0,
    UpdatedAt TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS Documents (
    DocumentId SERIAL PRIMARY KEY,
    Direction VARCHAR(20) NOT NULL CHECK (Direction IN ('INCOMING', 'OUTGOING')),
    IncomingNumber VARCHAR(50) NULL,
    DocumentNumber VARCHAR(80) NULL,
    Title VARCHAR(500) NOT NULL,
    ContentSummary TEXT NULL,
    DocumentType VARCHAR(80) NOT NULL DEFAULT 'Công văn',
    CategoryField VARCHAR(120) NULL,
    IssuingOrg VARCHAR(250) NULL,
    SignerName VARCHAR(150) NULL,
    IssueDate DATE NULL,
    ReceivedDate DATE NULL,
    DueDate DATE NULL,
    Confidentiality VARCHAR(20) NOT NULL DEFAULT 'THUONG' CHECK (Confidentiality IN ('THUONG', 'MAT', 'TOI_MAT', 'TUYET_MAT')),
    Urgency VARCHAR(20) NOT NULL DEFAULT 'THUONG' CHECK (Urgency IN ('THUONG', 'KHAN', 'THUONG_KHAN', 'HOA_TOC')),
    Status VARCHAR(50) NOT NULL,
    ApprovalLevelRequired INT NOT NULL DEFAULT 1,
    CurrentApprovalLevel INT NOT NULL DEFAULT 0,
    VersionLock BOOLEAN NOT NULL DEFAULT FALSE,
    DepartmentId INT NULL REFERENCES Departments(DepartmentId),
    AssignedUnitId INT NULL REFERENCES Departments(DepartmentId),
    CreatedBy INT NOT NULL REFERENCES Users(UserId),
    ApprovedBy INT NULL REFERENCES Users(UserId),
    SignedBy INT NULL REFERENCES Users(UserId),
    PublishedBy INT NULL REFERENCES Users(UserId),
    PublishedAt TIMESTAMP NULL,
    ArchivedAt TIMESTAMP NULL,
    ArchiveBoxCode VARCHAR(60) NULL,
    RetentionYears INT NOT NULL DEFAULT 10,
    RecallReason VARCHAR(500) NULL,
    RecalledAt TIMESTAMP NULL,
    ReplacedByDocumentId INT NULL,
    IsDeleted BOOLEAN NOT NULL DEFAULT FALSE,
    DeletedAt TIMESTAMP NULL,
    DeletedBy INT NULL REFERENCES Users(UserId),
    AiSummary TEXT NULL,
    AiSuggestedUnit VARCHAR(200) NULL,
    RowVer INT NOT NULL DEFAULT 1,
    CreatedAt TIMESTAMP NOT NULL DEFAULT NOW(),
    UpdatedAt TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS IX_Documents_Direction_Status ON Documents(Direction, Status) WHERE IsDeleted = FALSE;
CREATE INDEX IF NOT EXISTS IX_Documents_DocumentNumber ON Documents(DocumentNumber);
CREATE UNIQUE INDEX IF NOT EXISTS UX_Documents_IncomingNumber ON Documents(IncomingNumber)
    WHERE Direction = 'INCOMING' AND IncomingNumber IS NOT NULL AND IsDeleted = FALSE;
CREATE UNIQUE INDEX IF NOT EXISTS UX_Documents_OfficialOutgoingNumber ON Documents(DocumentNumber)
    WHERE Direction = 'OUTGOING' AND Status IN ('DA_PHAT_HANH', 'LUU_TRU') AND DocumentNumber IS NOT NULL AND IsDeleted = FALSE;

CREATE TABLE IF NOT EXISTS DocumentAttachments (
    AttachmentId SERIAL PRIMARY KEY,
    DocumentId INT NOT NULL REFERENCES Documents(DocumentId),
    VersionNumber INT NOT NULL DEFAULT 1,
    OriginalName VARCHAR(260) NOT NULL,
    StoredName VARCHAR(260) NOT NULL,
    MimeType VARCHAR(150) NOT NULL,
    SizeBytes BIGINT NOT NULL,
    Sha256Hash VARCHAR(64) NOT NULL,
    VirusScanStatus VARCHAR(20) NOT NULL DEFAULT 'CLEAN',
    IsOfficialSigned BOOLEAN NOT NULL DEFAULT FALSE,
    IsDeleted BOOLEAN NOT NULL DEFAULT FALSE,
    UploadedBy INT NOT NULL REFERENCES Users(UserId),
    UploadedAt TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS DocumentVersions (
    VersionId SERIAL PRIMARY KEY,
    DocumentId INT NOT NULL REFERENCES Documents(DocumentId),
    VersionNumber INT NOT NULL,
    Title VARCHAR(500) NOT NULL,
    ContentSummary TEXT NULL,
    ChangeNote VARCHAR(300) NULL,
    AttachmentId INT NULL REFERENCES DocumentAttachments(AttachmentId),
    CreatedBy INT NOT NULL REFERENCES Users(UserId),
    CreatedAt TIMESTAMP NOT NULL DEFAULT NOW()
);

-- 6. Tasks & Processing History
CREATE TABLE IF NOT EXISTS DocumentProcessing (
    TaskId SERIAL PRIMARY KEY,
    DocumentId INT NOT NULL REFERENCES Documents(DocumentId),
    AssignedToUserId INT NOT NULL REFERENCES Users(UserId),
    AssignedByUserId INT NOT NULL REFERENCES Users(UserId),
    RoleInTask VARCHAR(20) NOT NULL DEFAULT 'CHU_TRI' CHECK (RoleInTask IN ('CHU_TRI', 'PHOI_HOP')),
    Instruction VARCHAR(1000) NULL,
    Priority VARCHAR(20) NOT NULL DEFAULT 'BINH_THUONG',
    DueDate DATE NULL,
    ExtendedDueDate DATE NULL,
    ExtensionReason VARCHAR(500) NULL,
    ExtensionStatus VARCHAR(20) NOT NULL DEFAULT 'NONE' CHECK (ExtensionStatus IN ('NONE', 'PENDING', 'APPROVED', 'REJECTED')),
    Status VARCHAR(30) NOT NULL DEFAULT 'CHUA_TIEP_NHAN',
    ProgressPercent INT NOT NULL DEFAULT 0 CHECK (ProgressPercent >= 0 AND ProgressPercent <= 100),
    ResultReport TEXT NULL,
    ReturnReason VARCHAR(500) NULL,
    AcknowledgedAt TIMESTAMP NULL,
    CompletedAt TIMESTAMP NULL,
    ApprovedBy INT NULL REFERENCES Users(UserId),
    ApprovedAt TIMESTAMP NULL,
    RowVer INT NOT NULL DEFAULT 1,
    CreatedAt TIMESTAMP NOT NULL DEFAULT NOW(),
    UpdatedAt TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS IX_DocumentProcessing_Doc_User ON DocumentProcessing(DocumentId, AssignedToUserId);

CREATE TABLE IF NOT EXISTS DocumentProcessingHistory (
    HistoryId SERIAL PRIMARY KEY,
    TaskId INT NOT NULL REFERENCES DocumentProcessing(TaskId),
    ActionType VARCHAR(40) NOT NULL,
    OldAssigneeId INT NULL REFERENCES Users(UserId),
    NewAssigneeId INT NULL REFERENCES Users(UserId),
    OldDueDate DATE NULL,
    NewDueDate DATE NULL,
    Reason VARCHAR(500) NULL,
    ChangedBy INT NOT NULL REFERENCES Users(UserId),
    ChangedAt TIMESTAMP NOT NULL DEFAULT NOW()
);

-- 7. Approvals, Signatures, Recipients, Dispatches, StatusHistory
CREATE TABLE IF NOT EXISTS DocumentApprovals (
    ApprovalId SERIAL PRIMARY KEY,
    DocumentId INT NOT NULL REFERENCES Documents(DocumentId),
    StepOrder INT NOT NULL DEFAULT 1,
    ApproverUserId INT NOT NULL REFERENCES Users(UserId),
    Decision VARCHAR(30) NOT NULL CHECK (Decision IN ('PENDING', 'APPROVED', 'REJECTED', 'REVISION_REQUESTED')),
    Comment VARCHAR(1000) NULL,
    DecidedAt TIMESTAMP NULL,
    CreatedAt TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS DocumentSignatures (
    SignatureId SERIAL PRIMARY KEY,
    DocumentId INT NOT NULL REFERENCES Documents(DocumentId),
    SignerUserId INT NOT NULL REFERENCES Users(UserId),
    CertificateSerial VARCHAR(100) NOT NULL,
    SignatureHash TEXT NOT NULL,
    Algorithm VARCHAR(40) NOT NULL DEFAULT 'RSA-SHA256',
    PublicKeyPem TEXT NULL,
    SignedDigest VARCHAR(128) NULL,
    VersionNumber INT NOT NULL DEFAULT 1,
    SignedAt TIMESTAMP NOT NULL DEFAULT NOW(),
    VerificationStatus VARCHAR(30) NOT NULL DEFAULT 'VALID'
);

CREATE TABLE IF NOT EXISTS DocumentRecipients (
    RecipientId SERIAL PRIMARY KEY,
    DocumentId INT NOT NULL REFERENCES Documents(DocumentId),
    DepartmentId INT NULL REFERENCES Departments(DepartmentId),
    ExternalOrgName VARCHAR(250) NULL,
    DeliveryStatus VARCHAR(30) NOT NULL DEFAULT 'CHO_PHAT_HANH' CHECK (DeliveryStatus IN ('CHO_PHAT_HANH', 'DA_GUI', 'DA_TIEP_NHAN')),
    ConfirmedBy INT NULL REFERENCES Users(UserId),
    ConfirmedAt TIMESTAMP NULL
);

CREATE TABLE IF NOT EXISTS DocumentDispatches (
    DispatchId SERIAL PRIMARY KEY,
    DocumentId INT NOT NULL REFERENCES Documents(DocumentId),
    DispatchedBy INT NOT NULL REFERENCES Users(UserId),
    DispatchChannel VARCHAR(50) NOT NULL DEFAULT 'Hệ thống điện tử QNU',
    TrackingCode VARCHAR(80) NOT NULL,
    DispatchedAt TIMESTAMP NOT NULL DEFAULT NOW(),
    Notes VARCHAR(500) NULL
);

CREATE TABLE IF NOT EXISTS DocumentStatusHistory (
    HistoryId SERIAL PRIMARY KEY,
    DocumentId INT NOT NULL REFERENCES Documents(DocumentId),
    FromStatus VARCHAR(50) NULL,
    ToStatus VARCHAR(50) NOT NULL,
    ChangedBy INT NOT NULL REFERENCES Users(UserId),
    Note VARCHAR(500) NULL,
    ChangedAt TIMESTAMP NOT NULL DEFAULT NOW()
);

-- 8. Templates, Delegations, Configs, Backups, EmailLogs
CREATE TABLE IF NOT EXISTS DocumentTemplates (
    TemplateId SERIAL PRIMARY KEY,
    Code VARCHAR(40) NOT NULL UNIQUE,
    Name VARCHAR(200) NOT NULL,
    DocumentType VARCHAR(80) NOT NULL,
    TitleTemplate VARCHAR(300) NOT NULL,
    BodyTemplate TEXT NOT NULL,
    IsActive BOOLEAN NOT NULL DEFAULT TRUE,
    CreatedBy INT NULL REFERENCES Users(UserId),
    CreatedAt TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS Delegations (
    DelegationId SERIAL PRIMARY KEY,
    FromUserId INT NOT NULL REFERENCES Users(UserId),
    ToUserId INT NOT NULL REFERENCES Users(UserId),
    ScopeDepartmentId INT NULL REFERENCES Departments(DepartmentId),
    PermissionsCsv VARCHAR(300) NOT NULL DEFAULT 'DOC_ASSIGN,DOC_APPROVE_SIGN',
    StartDate TIMESTAMP NOT NULL,
    EndDate TIMESTAMP NOT NULL,
    Reason VARCHAR(400) NOT NULL,
    IsActive BOOLEAN NOT NULL DEFAULT TRUE,
    CreatedAt TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS SystemConfigs (
    ConfigKey VARCHAR(80) PRIMARY KEY,
    ConfigGroup VARCHAR(50) NOT NULL,
    ConfigValue VARCHAR(1000) NOT NULL,
    Description VARCHAR(300) NULL,
    UpdatedBy INT NULL REFERENCES Users(UserId),
    UpdatedAt TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS BackupRecords (
    BackupId SERIAL PRIMARY KEY,
    BackupType VARCHAR(30) NOT NULL,
    FilePath VARCHAR(500) NOT NULL,
    SizeBytes BIGINT NULL,
    Sha256Hash VARCHAR(64) NULL,
    Status VARCHAR(30) NOT NULL DEFAULT 'COMPLETED',
    CreatedBy INT NULL REFERENCES Users(UserId),
    VerifiedAt TIMESTAMP NULL,
    CreatedAt TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS Notifications (
    NotificationId SERIAL PRIMARY KEY,
    UserId INT NOT NULL REFERENCES Users(UserId),
    Type VARCHAR(50) NOT NULL,
    Title VARCHAR(250) NOT NULL,
    Message VARCHAR(1000) NOT NULL,
    RelatedEntityType VARCHAR(50) NULL,
    RelatedEntityId INT NULL,
    IsRead BOOLEAN NOT NULL DEFAULT FALSE,
    ReadAt TIMESTAMP NULL,
    CreatedAt TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS IX_Notifications_User_Read ON Notifications(UserId, IsRead, CreatedAt DESC);

CREATE TABLE IF NOT EXISTS SecurityEvents (
    EventId SERIAL PRIMARY KEY,
    UserId INT NULL REFERENCES Users(UserId),
    EventType VARCHAR(60) NOT NULL,
    Severity VARCHAR(20) NOT NULL DEFAULT 'MEDIUM',
    IpAddress VARCHAR(64) NULL,
    Details VARCHAR(1000) NULL,
    Resolved BOOLEAN NOT NULL DEFAULT FALSE,
    CreatedAt TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS AuditLogs (
    AuditLogId BIGSERIAL PRIMARY KEY,
    UserId INT NULL,
    Username VARCHAR(60) NULL,
    RoleCode VARCHAR(30) NULL,
    Action VARCHAR(80) NOT NULL,
    EntityType VARCHAR(60) NOT NULL,
    EntityId VARCHAR(60) NULL,
    Details VARCHAR(1000) NULL,
    BeforeData TEXT NULL,
    AfterData TEXT NULL,
    IpAddress VARCHAR(64) NULL,
    UserAgent VARCHAR(300) NULL,
    SessionId VARCHAR(64) NULL,
    RequestId VARCHAR(64) NULL,
    Result VARCHAR(20) NOT NULL DEFAULT 'SUCCESS',
    Severity VARCHAR(20) NOT NULL DEFAULT 'INFO',
    PrevHash VARCHAR(64) NULL,
    EntryHash VARCHAR(64) NULL,
    CreatedAt TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS IX_AuditLogs_CreatedAt ON AuditLogs(CreatedAt DESC);
CREATE INDEX IF NOT EXISTS IX_AuditLogs_Action ON AuditLogs(Action);

CREATE OR REPLACE FUNCTION fn_auditlogs_immutable()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'Bảng AuditLogs là nhật ký bất biến (append-only), nghiêm cấm chỉnh sửa hoặc xóa bản ghi.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS TR_AuditLogs_Immutable ON AuditLogs;
CREATE TRIGGER TR_AuditLogs_Immutable
BEFORE UPDATE OR DELETE ON AuditLogs
FOR EACH ROW EXECUTE FUNCTION fn_auditlogs_immutable();

CREATE TABLE IF NOT EXISTS EmailLogs (
    EmailLogId BIGSERIAL PRIMARY KEY,
    UserId INT NULL REFERENCES Users(UserId),
    RecipientEmail VARCHAR(150) NOT NULL,
    Subject VARCHAR(250) NOT NULL,
    EmailType VARCHAR(40) NOT NULL,
    Status VARCHAR(30) NOT NULL,
    MessageId VARCHAR(200) NULL,
    ErrorMessage VARCHAR(500) NULL,
    SentBy INT NULL REFERENCES Users(UserId),
    CreatedAt TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS IX_EmailLogs_CreatedAt ON EmailLogs(CreatedAt DESC);

-- Default configs, templates, and sequences (idempotent)
INSERT INTO DocumentTemplates (Code, Name, DocumentType, TitleTemplate, BodyTemplate) VALUES
  ('CV_HANH_CHINH', 'Công văn hành chính chuẩn QNU', 'Công văn',
   'V/v [Nội dung chính của công văn]',
   E'Kính gửi: [Cơ quan/Đơn vị nhận]\n\nThực hiện chỉ đạo của Ban Giám hiệu Trường Đại học Quy Nhơn về [căn cứ], Nhà trường trân trọng đề nghị Quý đơn vị phối hợp thực hiện các nội dung sau:\n1. ...\n2. ...\n\nTrân trọng.'),
  ('TO_TRINH', 'Tờ trình phê duyệt kế hoạch/kinh phí', 'Tờ trình',
   'Tờ trình V/v [Tên kế hoạch/đề xuất]',
   E'Kính gửi: Ban Giám hiệu Trường Đại học Quy Nhơn\n\nCăn cứ nhu cầu thực tế tại đơn vị, [Tên đơn vị] kính trình Ban Giám hiệu xem xét phê duyệt:\n- Mục tiêu:\n- Nội dung thực hiện:\n- Thời gian và dự kiến kết quả:\n\nKính trình Ban Giám hiệu xem xét, quyết định.'),
  ('BAO_CAO', 'Báo cáo kết quả thực hiện nhiệm vụ', 'Báo cáo',
   'Báo cáo kết quả [Tên nhiệm vụ/chuyên đề]',
   E'1. Tình hình triển khai:\n2. Kết quả đạt được:\n3. Hạn chế và đề xuất kiến nghị:')
ON CONFLICT (Code) DO NOTHING;

INSERT INTO SystemConfigs (ConfigKey, ConfigGroup, ConfigValue, Description) VALUES
  ('SECURITY.MAX_FAILED_LOGINS', 'SECURITY', '5', 'Số lần đăng nhập sai tối đa trước khi khóa tạm 15 phút'),
  ('SECURITY.LOCKOUT_MINUTES', 'SECURITY', '15', 'Thời gian khóa tạm thời khi vượt ngưỡng đăng nhập sai'),
  ('SECURITY.REQUIRE_MFA_HIGH_ROLES', 'SECURITY', 'false', 'Bắt buộc bật MFA TOTP với tài khoản ADMIN và LANH_DAO'),
  ('UPLOAD.MAX_FILE_MB', 'STORAGE', '15', 'Dung lượng tối đa mỗi tệp đính kèm (MB)'),
  ('CATALOG.URGENCY', 'CATALOG', 'THUONG:Thường,KHAN:Khẩn,THUONG_KHAN:Thượng khẩn,HOA_TOC:Hỏa tốc', 'Danh mục độ khẩn thống nhất'),
  ('CATALOG.CONFIDENTIALITY', 'CATALOG', 'THUONG:Thường,MAT:Mật,TOI_MAT:Tối mật,TUYET_MAT:Tuyệt mật', 'Danh mục độ mật thống nhất'),
  ('SMTP.HOST', 'EMAIL', '', 'Máy chủ SMTP gửi email tự động (VD: smtp.gmail.com)'),
  ('SMTP.PORT', 'EMAIL', '587', 'Cổng kết nối SMTP (587 cho STARTTLS hoặc 465 cho SSL)'),
  ('SMTP.USER', 'EMAIL', '', 'Tài khoản email gửi thông báo hệ thống'),
  ('SMTP.FROM', 'EMAIL', 'Công văn số QNU <no-reply@qnu.edu.vn>', 'Tên và địa chỉ hiển thị người gửi email')
ON CONFLICT (ConfigKey) DO NOTHING;
