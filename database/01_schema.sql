-- ============================================================================
-- HỆ THỐNG CÔNG VĂN SỐ QNU (Trường Đại học Quy Nhơn)
-- Cơ sở dữ liệu: Microsoft SQL Server 2022
-- Lưu ý: Chạy script này để khởi tạo CSDL mới [CongVanSoQNU] (an toàn, không đè DB cũ)
-- ============================================================================

SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
GO

IF DB_ID(N'CongVanSoQNU') IS NULL
BEGIN
    CREATE DATABASE [CongVanSoQNU];
END
GO

USE [CongVanSoQNU];
GO
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
GO

-- 1. Roles & Permissions
IF OBJECT_ID(N'dbo.Roles', N'U') IS NULL
CREATE TABLE dbo.Roles (
    RoleId INT IDENTITY(1,1) PRIMARY KEY,
    Code NVARCHAR(30) NOT NULL UNIQUE,
    Name NVARCHAR(100) NOT NULL,
    Description NVARCHAR(300) NULL
);
GO

IF OBJECT_ID(N'dbo.Permissions', N'U') IS NULL
CREATE TABLE dbo.Permissions (
    PermissionId INT IDENTITY(1,1) PRIMARY KEY,
    Code NVARCHAR(80) NOT NULL UNIQUE,
    Module NVARCHAR(50) NOT NULL,
    Description NVARCHAR(250) NULL
);
GO

IF OBJECT_ID(N'dbo.RolePermissions', N'U') IS NULL
CREATE TABLE dbo.RolePermissions (
    RoleId INT NOT NULL FOREIGN KEY REFERENCES dbo.Roles(RoleId),
    PermissionId INT NOT NULL FOREIGN KEY REFERENCES dbo.Permissions(PermissionId),
    PRIMARY KEY (RoleId, PermissionId)
);
GO

-- 2. Departments (Đơn vị / Khoa / Phòng ban / Trung tâm)
IF OBJECT_ID(N'dbo.Departments', N'U') IS NULL
CREATE TABLE dbo.Departments (
    DepartmentId INT IDENTITY(1,1) PRIMARY KEY,
    Code NVARCHAR(30) NOT NULL UNIQUE,
    Name NVARCHAR(200) NOT NULL,
    UnitType NVARCHAR(50) NOT NULL DEFAULT N'Phòng ban',
    ParentId INT NULL FOREIGN KEY REFERENCES dbo.Departments(DepartmentId),
    HeadUserId INT NULL,
    IsActive BIT NOT NULL DEFAULT 1,
    MergedIntoDepartmentId INT NULL FOREIGN KEY REFERENCES dbo.Departments(DepartmentId),
    CreatedAt DATETIME2 NOT NULL DEFAULT SYSDATETIME(),
    UpdatedAt DATETIME2 NOT NULL DEFAULT SYSDATETIME()
);
GO

-- 3. Users (Nguyên tắc 1 cán bộ - 1 mã định danh - 1 tài khoản - 1 email - 1 SĐT)
IF OBJECT_ID(N'dbo.Users', N'U') IS NULL
CREATE TABLE dbo.Users (
    UserId INT IDENTITY(1,1) PRIMARY KEY,
    StaffCode NVARCHAR(30) NOT NULL,
    Username NVARCHAR(60) NOT NULL,
    PasswordHash NVARCHAR(255) NOT NULL,
    FullName NVARCHAR(150) NOT NULL,
    Email NVARCHAR(150) NOT NULL,
    Phone NVARCHAR(20) NOT NULL,
    EmailVerified BIT NOT NULL DEFAULT 0,
    PhoneVerified BIT NOT NULL DEFAULT 0,
    Position NVARCHAR(120) NULL,
    DepartmentId INT NULL FOREIGN KEY REFERENCES dbo.Departments(DepartmentId),
    RoleCode NVARCHAR(30) NOT NULL FOREIGN KEY REFERENCES dbo.Roles(Code),
    MfaEnabled BIT NOT NULL DEFAULT 0,
    MfaSecret NVARCHAR(100) NULL,
    MustChangePassword BIT NOT NULL DEFAULT 1,
    FailedLoginAttempts INT NOT NULL DEFAULT 0,
    LockedUntil DATETIME2 NULL,
    IsActive BIT NOT NULL DEFAULT 1,
    LastLoginAt DATETIME2 NULL,
    CreatedAt DATETIME2 NOT NULL DEFAULT SYSDATETIME(),
    UpdatedAt DATETIME2 NOT NULL DEFAULT SYSDATETIME()
);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_Users_StaffCode' AND object_id = OBJECT_ID('dbo.Users'))
    CREATE UNIQUE INDEX UX_Users_StaffCode ON dbo.Users(StaffCode);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_Users_Username' AND object_id = OBJECT_ID('dbo.Users'))
    CREATE UNIQUE INDEX UX_Users_Username ON dbo.Users(Username);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_Users_Email' AND object_id = OBJECT_ID('dbo.Users'))
    CREATE UNIQUE INDEX UX_Users_Email ON dbo.Users(Email);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_Users_Phone' AND object_id = OBJECT_ID('dbo.Users'))
    CREATE UNIQUE INDEX UX_Users_Phone ON dbo.Users(Phone);
GO

IF OBJECT_ID(N'dbo.UserRoles', N'U') IS NULL
CREATE TABLE dbo.UserRoles (
    UserId INT NOT NULL FOREIGN KEY REFERENCES dbo.Users(UserId),
    RoleCode NVARCHAR(30) NOT NULL FOREIGN KEY REFERENCES dbo.Roles(Code),
    AssignedBy INT NULL FOREIGN KEY REFERENCES dbo.Users(UserId),
    AssignedAt DATETIME2 NOT NULL DEFAULT SYSDATETIME(),
    PRIMARY KEY (UserId, RoleCode)
);
GO

IF OBJECT_ID(N'dbo.DepartmentHistory', N'U') IS NULL
CREATE TABLE dbo.DepartmentHistory (
    HistoryId INT IDENTITY(1,1) PRIMARY KEY,
    UserId INT NOT NULL FOREIGN KEY REFERENCES dbo.Users(UserId),
    OldDepartmentId INT NULL FOREIGN KEY REFERENCES dbo.Departments(DepartmentId),
    NewDepartmentId INT NULL FOREIGN KEY REFERENCES dbo.Departments(DepartmentId),
    OldPosition NVARCHAR(120) NULL,
    NewPosition NVARCHAR(120) NULL,
    OldRoleCode NVARCHAR(30) NULL,
    NewRoleCode NVARCHAR(30) NULL,
    Reason NVARCHAR(300) NULL,
    ChangedBy INT NULL FOREIGN KEY REFERENCES dbo.Users(UserId),
    ChangedAt DATETIME2 NOT NULL DEFAULT SYSDATETIME()
);
GO

IF OBJECT_ID(N'dbo.UserSessions', N'U') IS NULL
CREATE TABLE dbo.UserSessions (
    SessionId NVARCHAR(64) PRIMARY KEY,
    UserId INT NOT NULL FOREIGN KEY REFERENCES dbo.Users(UserId),
    RefreshTokenHash NVARCHAR(255) NOT NULL,
    DeviceInfo NVARCHAR(300) NULL,
    IpAddress NVARCHAR(64) NULL,
    IsRevoked BIT NOT NULL DEFAULT 0,
    ExpiresAt DATETIME2 NOT NULL,
    CreatedAt DATETIME2 NOT NULL DEFAULT SYSDATETIME(),
    LastUsedAt DATETIME2 NOT NULL DEFAULT SYSDATETIME()
);
GO

IF OBJECT_ID(N'dbo.IdentityVerifications', N'U') IS NULL
CREATE TABLE dbo.IdentityVerifications (
    VerificationId INT IDENTITY(1,1) PRIMARY KEY,
    UserId INT NOT NULL FOREIGN KEY REFERENCES dbo.Users(UserId),
    Channel NVARCHAR(20) NOT NULL, -- EMAIL, PHONE, MFA
    Target NVARCHAR(150) NOT NULL,
    CodeHash NVARCHAR(255) NOT NULL,
    ExpiresAt DATETIME2 NOT NULL,
    VerifiedAt DATETIME2 NULL,
    CreatedAt DATETIME2 NOT NULL DEFAULT SYSDATETIME()
);
GO

-- 4. Documents (Văn bản đến & Văn bản đi)
IF OBJECT_ID(N'dbo.Documents', N'U') IS NULL
CREATE TABLE dbo.Documents (
    DocumentId INT IDENTITY(1,1) PRIMARY KEY,
    Direction NVARCHAR(20) NOT NULL CHECK (Direction IN ('INCOMING', 'OUTGOING')),
    IncomingNumber NVARCHAR(50) NULL,
    DocumentNumber NVARCHAR(80) NULL,
    Title NVARCHAR(500) NOT NULL,
    ContentSummary NVARCHAR(MAX) NULL,
    DocumentType NVARCHAR(80) NOT NULL DEFAULT N'Công văn',
    IssuingOrg NVARCHAR(250) NULL,
    SignerName NVARCHAR(150) NULL,
    IssueDate DATE NULL,
    ReceivedDate DATE NULL,
    DueDate DATE NULL,
    Confidentiality NVARCHAR(20) NOT NULL DEFAULT N'THUONG' CHECK (Confidentiality IN ('THUONG', 'MAT', 'TOI_MAT')),
    Urgency NVARCHAR(20) NOT NULL DEFAULT N'THUONG' CHECK (Urgency IN ('THUONG', 'KHAN', 'HOA_TOC')),
    Status NVARCHAR(50) NOT NULL,
    DepartmentId INT NULL FOREIGN KEY REFERENCES dbo.Departments(DepartmentId),
    AssignedUnitId INT NULL FOREIGN KEY REFERENCES dbo.Departments(DepartmentId),
    CreatedBy INT NOT NULL FOREIGN KEY REFERENCES dbo.Users(UserId),
    ApprovedBy INT NULL FOREIGN KEY REFERENCES dbo.Users(UserId),
    SignedBy INT NULL FOREIGN KEY REFERENCES dbo.Users(UserId),
    PublishedBy INT NULL FOREIGN KEY REFERENCES dbo.Users(UserId),
    PublishedAt DATETIME2 NULL,
    ArchivedAt DATETIME2 NULL,
    ArchiveBoxCode NVARCHAR(60) NULL,
    RetentionYears INT NOT NULL DEFAULT 10,
    IsDeleted BIT NOT NULL DEFAULT 0,
    DeletedAt DATETIME2 NULL,
    DeletedBy INT NULL FOREIGN KEY REFERENCES dbo.Users(UserId),
    AiSummary NVARCHAR(MAX) NULL,
    AiSuggestedUnit NVARCHAR(200) NULL,
    CreatedAt DATETIME2 NOT NULL DEFAULT SYSDATETIME(),
    UpdatedAt DATETIME2 NOT NULL DEFAULT SYSDATETIME()
);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Documents_Direction_Status' AND object_id = OBJECT_ID('dbo.Documents'))
    CREATE INDEX IX_Documents_Direction_Status ON dbo.Documents(Direction, Status) WHERE IsDeleted = 0;
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Documents_DocumentNumber' AND object_id = OBJECT_ID('dbo.Documents'))
    CREATE INDEX IX_Documents_DocumentNumber ON dbo.Documents(DocumentNumber);
GO

IF OBJECT_ID(N'dbo.DocumentAttachments', N'U') IS NULL
CREATE TABLE dbo.DocumentAttachments (
    AttachmentId INT IDENTITY(1,1) PRIMARY KEY,
    DocumentId INT NOT NULL FOREIGN KEY REFERENCES dbo.Documents(DocumentId),
    VersionNumber INT NOT NULL DEFAULT 1,
    OriginalName NVARCHAR(260) NOT NULL,
    StoredName NVARCHAR(260) NOT NULL,
    MimeType NVARCHAR(150) NOT NULL,
    SizeBytes BIGINT NOT NULL,
    Sha256Hash NVARCHAR(64) NOT NULL,
    VirusScanStatus NVARCHAR(20) NOT NULL DEFAULT 'CLEAN',
    IsOfficialSigned BIT NOT NULL DEFAULT 0,
    IsDeleted BIT NOT NULL DEFAULT 0,
    UploadedBy INT NOT NULL FOREIGN KEY REFERENCES dbo.Users(UserId),
    UploadedAt DATETIME2 NOT NULL DEFAULT SYSDATETIME()
);
GO

IF OBJECT_ID(N'dbo.DocumentVersions', N'U') IS NULL
CREATE TABLE dbo.DocumentVersions (
    VersionId INT IDENTITY(1,1) PRIMARY KEY,
    DocumentId INT NOT NULL FOREIGN KEY REFERENCES dbo.Documents(DocumentId),
    VersionNumber INT NOT NULL,
    Title NVARCHAR(500) NOT NULL,
    ContentSummary NVARCHAR(MAX) NULL,
    ChangeNote NVARCHAR(300) NULL,
    AttachmentId INT NULL FOREIGN KEY REFERENCES dbo.DocumentAttachments(AttachmentId),
    CreatedBy INT NOT NULL FOREIGN KEY REFERENCES dbo.Users(UserId),
    CreatedAt DATETIME2 NOT NULL DEFAULT SYSDATETIME()
);
GO

-- 5. DocumentProcessing (Phân công & Tiến độ xử lý)
IF OBJECT_ID(N'dbo.DocumentProcessing', N'U') IS NULL
CREATE TABLE dbo.DocumentProcessing (
    TaskId INT IDENTITY(1,1) PRIMARY KEY,
    DocumentId INT NOT NULL FOREIGN KEY REFERENCES dbo.Documents(DocumentId),
    AssignedToUserId INT NOT NULL FOREIGN KEY REFERENCES dbo.Users(UserId),
    AssignedByUserId INT NOT NULL FOREIGN KEY REFERENCES dbo.Users(UserId),
    RoleInTask NVARCHAR(20) NOT NULL DEFAULT 'CHU_TRI' CHECK (RoleInTask IN ('CHU_TRI', 'PHOI_HOP')),
    Instruction NVARCHAR(1000) NULL,
    Priority NVARCHAR(20) NOT NULL DEFAULT 'BINH_THUONG',
    DueDate DATE NULL,
    ExtendedDueDate DATE NULL,
    ExtensionReason NVARCHAR(500) NULL,
    ExtensionStatus NVARCHAR(20) NOT NULL DEFAULT 'NONE' CHECK (ExtensionStatus IN ('NONE', 'PENDING', 'APPROVED', 'REJECTED')),
    Status NVARCHAR(30) NOT NULL DEFAULT 'CHUA_TIEP_NHAN',
    ProgressPercent INT NOT NULL DEFAULT 0 CHECK (ProgressPercent >= 0 AND ProgressPercent <= 100),
    ResultReport NVARCHAR(MAX) NULL,
    ReturnReason NVARCHAR(500) NULL,
    AcknowledgedAt DATETIME2 NULL,
    CompletedAt DATETIME2 NULL,
    ApprovedBy INT NULL FOREIGN KEY REFERENCES dbo.Users(UserId),
    ApprovedAt DATETIME2 NULL,
    CreatedAt DATETIME2 NOT NULL DEFAULT SYSDATETIME(),
    UpdatedAt DATETIME2 NOT NULL DEFAULT SYSDATETIME()
);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_DocumentProcessing_Doc_User' AND object_id = OBJECT_ID('dbo.DocumentProcessing'))
    CREATE INDEX IX_DocumentProcessing_Doc_User ON dbo.DocumentProcessing(DocumentId, AssignedToUserId);
GO

-- 6. Approvals, Signatures, Recipients, StatusHistory
IF OBJECT_ID(N'dbo.DocumentApprovals', N'U') IS NULL
CREATE TABLE dbo.DocumentApprovals (
    ApprovalId INT IDENTITY(1,1) PRIMARY KEY,
    DocumentId INT NOT NULL FOREIGN KEY REFERENCES dbo.Documents(DocumentId),
    StepOrder INT NOT NULL DEFAULT 1,
    ApproverUserId INT NOT NULL FOREIGN KEY REFERENCES dbo.Users(UserId),
    Decision NVARCHAR(30) NOT NULL CHECK (Decision IN ('PENDING', 'APPROVED', 'REJECTED', 'REVISION_REQUESTED')),
    Comment NVARCHAR(1000) NULL,
    DecidedAt DATETIME2 NULL,
    CreatedAt DATETIME2 NOT NULL DEFAULT SYSDATETIME()
);
GO

IF OBJECT_ID(N'dbo.DocumentSignatures', N'U') IS NULL
CREATE TABLE dbo.DocumentSignatures (
    SignatureId INT IDENTITY(1,1) PRIMARY KEY,
    DocumentId INT NOT NULL FOREIGN KEY REFERENCES dbo.Documents(DocumentId),
    SignerUserId INT NOT NULL FOREIGN KEY REFERENCES dbo.Users(UserId),
    CertificateSerial NVARCHAR(100) NOT NULL,
    SignatureHash NVARCHAR(MAX) NOT NULL,
    SignedAt DATETIME2 NOT NULL DEFAULT SYSDATETIME(),
    VerificationStatus NVARCHAR(30) NOT NULL DEFAULT 'VALID'
);
GO

IF OBJECT_ID(N'dbo.DocumentRecipients', N'U') IS NULL
CREATE TABLE dbo.DocumentRecipients (
    RecipientId INT IDENTITY(1,1) PRIMARY KEY,
    DocumentId INT NOT NULL FOREIGN KEY REFERENCES dbo.Documents(DocumentId),
    DepartmentId INT NULL FOREIGN KEY REFERENCES dbo.Departments(DepartmentId),
    ExternalOrgName NVARCHAR(250) NULL,
    DeliveryStatus NVARCHAR(30) NOT NULL DEFAULT 'CHO_PHAT_HANH' CHECK (DeliveryStatus IN ('CHO_PHAT_HANH', 'DA_GUI', 'DA_TIEP_NHAN')),
    ConfirmedBy INT NULL FOREIGN KEY REFERENCES dbo.Users(UserId),
    ConfirmedAt DATETIME2 NULL
);
GO

IF OBJECT_ID(N'dbo.DocumentDispatches', N'U') IS NULL
CREATE TABLE dbo.DocumentDispatches (
    DispatchId INT IDENTITY(1,1) PRIMARY KEY,
    DocumentId INT NOT NULL FOREIGN KEY REFERENCES dbo.Documents(DocumentId),
    DispatchedBy INT NOT NULL FOREIGN KEY REFERENCES dbo.Users(UserId),
    DispatchChannel NVARCHAR(50) NOT NULL DEFAULT N'Hệ thống điện tử QNU',
    TrackingCode NVARCHAR(80) NOT NULL,
    DispatchedAt DATETIME2 NOT NULL DEFAULT SYSDATETIME(),
    Notes NVARCHAR(500) NULL
);
GO

IF OBJECT_ID(N'dbo.DocumentStatusHistory', N'U') IS NULL
CREATE TABLE dbo.DocumentStatusHistory (
    HistoryId INT IDENTITY(1,1) PRIMARY KEY,
    DocumentId INT NOT NULL FOREIGN KEY REFERENCES dbo.Documents(DocumentId),
    FromStatus NVARCHAR(50) NULL,
    ToStatus NVARCHAR(50) NOT NULL,
    ChangedBy INT NOT NULL FOREIGN KEY REFERENCES dbo.Users(UserId),
    Note NVARCHAR(500) NULL,
    ChangedAt DATETIME2 NOT NULL DEFAULT SYSDATETIME()
);
GO

-- 7. Notifications & SecurityEvents
IF OBJECT_ID(N'dbo.Notifications', N'U') IS NULL
CREATE TABLE dbo.Notifications (
    NotificationId INT IDENTITY(1,1) PRIMARY KEY,
    UserId INT NOT NULL FOREIGN KEY REFERENCES dbo.Users(UserId),
    Type NVARCHAR(50) NOT NULL,
    Title NVARCHAR(250) NOT NULL,
    Message NVARCHAR(1000) NOT NULL,
    RelatedEntityType NVARCHAR(50) NULL,
    RelatedEntityId INT NULL,
    IsRead BIT NOT NULL DEFAULT 0,
    ReadAt DATETIME2 NULL,
    CreatedAt DATETIME2 NOT NULL DEFAULT SYSDATETIME()
);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Notifications_User_Read' AND object_id = OBJECT_ID('dbo.Notifications'))
    CREATE INDEX IX_Notifications_User_Read ON dbo.Notifications(UserId, IsRead, CreatedAt DESC);
GO

IF OBJECT_ID(N'dbo.SecurityEvents', N'U') IS NULL
CREATE TABLE dbo.SecurityEvents (
    EventId INT IDENTITY(1,1) PRIMARY KEY,
    UserId INT NULL FOREIGN KEY REFERENCES dbo.Users(UserId),
    EventType NVARCHAR(60) NOT NULL,
    Severity NVARCHAR(20) NOT NULL DEFAULT 'MEDIUM',
    IpAddress NVARCHAR(64) NULL,
    Details NVARCHAR(1000) NULL,
    Resolved BIT NOT NULL DEFAULT 0,
    CreatedAt DATETIME2 NOT NULL DEFAULT SYSDATETIME()
);
GO

-- 8. AuditLogs (CHỈ ADMIN ĐƯỢC XEM - Bất biến, bảo toàn lịch sử)
IF OBJECT_ID(N'dbo.AuditLogs', N'U') IS NULL
CREATE TABLE dbo.AuditLogs (
    AuditLogId BIGINT IDENTITY(1,1) PRIMARY KEY,
    UserId INT NULL,
    Username NVARCHAR(60) NULL,
    RoleCode NVARCHAR(30) NULL,
    Action NVARCHAR(80) NOT NULL,
    EntityType NVARCHAR(60) NOT NULL,
    EntityId NVARCHAR(60) NULL,
    Details NVARCHAR(1000) NULL,
    BeforeData NVARCHAR(MAX) NULL,
    AfterData NVARCHAR(MAX) NULL,
    IpAddress NVARCHAR(64) NULL,
    UserAgent NVARCHAR(300) NULL,
    SessionId NVARCHAR(64) NULL,
    RequestId NVARCHAR(64) NULL,
    Result NVARCHAR(20) NOT NULL DEFAULT 'SUCCESS',
    Severity NVARCHAR(20) NOT NULL DEFAULT 'INFO',
    CreatedAt DATETIME2 NOT NULL DEFAULT SYSDATETIME()
);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_AuditLogs_CreatedAt' AND object_id = OBJECT_ID('dbo.AuditLogs'))
    CREATE INDEX IX_AuditLogs_CreatedAt ON dbo.AuditLogs(CreatedAt DESC);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_AuditLogs_Action' AND object_id = OBJECT_ID('dbo.AuditLogs'))
    CREATE INDEX IX_AuditLogs_Action ON dbo.AuditLogs(Action);
GO
