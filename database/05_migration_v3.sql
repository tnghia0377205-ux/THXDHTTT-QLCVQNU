-- ============================================================================
-- MIGRATION V3 - ĐƠN VỊ ĐẦU MỐI QUẢN LÝ CÔNG VĂN & GỬI EMAIL TỰ ĐỘNG
-- ============================================================================
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
GO

USE [CongVanSoQNU];
GO

-- 1. Đánh dấu đơn vị đầu mối quản lý toàn bộ công văn trên bảng Departments
IF COL_LENGTH('dbo.Departments', 'IsCentralDocHub') IS NULL
    ALTER TABLE dbo.Departments ADD IsCentralDocHub BIT NOT NULL CONSTRAINT DF_Dept_CentralHub DEFAULT 0;
IF COL_LENGTH('dbo.Departments', 'RoleDescription') IS NULL
    ALTER TABLE dbo.Departments ADD RoleDescription NVARCHAR(300) NULL;
GO

-- Đảm bảo tồn tại và đánh dấu "Phòng Hành chính - Tổng hợp" là nơi quản lý toàn bộ công văn
IF NOT EXISTS (SELECT 1 FROM dbo.Departments WHERE Code = 'PHC_TH')
BEGIN
    DECLARE @bgh INT = (SELECT TOP 1 DepartmentId FROM dbo.Departments WHERE Code = 'BGH');
    INSERT INTO dbo.Departments (Code, Name, UnitType, ParentId, IsActive, IsCentralDocHub, RoleDescription)
    VALUES (
        'PHC_TH',
        N'Phòng Hành chính - Tổng hợp',
        N'Phòng ban',
        @bgh,
        1,
        1,
        N'Đơn vị đầu mối tiếp nhận, đăng ký, điều phối, phát hành và quản lý toàn bộ công văn toàn Trường'
    );
END
ELSE
BEGIN
    UPDATE dbo.Departments
    SET Name = N'Phòng Hành chính - Tổng hợp',
        IsActive = 1,
        IsCentralDocHub = 1,
        RoleDescription = N'Đơn vị đầu mối tiếp nhận, đăng ký, điều phối, phát hành và quản lý toàn bộ công văn toàn Trường',
        UpdatedAt = SYSDATETIME()
    WHERE Code = 'PHC_TH';
END
GO

-- 2. Bảng theo dõi lịch sử gửi email tự động (không lưu mật khẩu thô)
IF OBJECT_ID(N'dbo.EmailLogs', N'U') IS NULL
CREATE TABLE dbo.EmailLogs (
    EmailLogId BIGINT IDENTITY(1,1) PRIMARY KEY,
    UserId INT NULL FOREIGN KEY REFERENCES dbo.Users(UserId),
    RecipientEmail NVARCHAR(150) NOT NULL,
    Subject NVARCHAR(250) NOT NULL,
    EmailType NVARCHAR(40) NOT NULL, -- ACCOUNT_CREATED, PASSWORD_RESET, PASSWORD_RECOVERY, TEST_SMTP
    Status NVARCHAR(30) NOT NULL,    -- SENT, FAILED, SMTP_NOT_CONFIGURED
    MessageId NVARCHAR(200) NULL,
    ErrorMessage NVARCHAR(500) NULL,
    SentBy INT NULL FOREIGN KEY REFERENCES dbo.Users(UserId),
    CreatedAt DATETIME2 NOT NULL DEFAULT SYSDATETIME()
);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_EmailLogs_CreatedAt' AND object_id = OBJECT_ID('dbo.EmailLogs'))
    CREATE INDEX IX_EmailLogs_CreatedAt ON dbo.EmailLogs(CreatedAt DESC);
GO

-- 3. Cấu hình tham số SMTP dùng chung (mật khẩu SMTP_PASS cấu hình bảo mật qua biến môi trường .env)
IF NOT EXISTS (SELECT 1 FROM dbo.SystemConfigs WHERE ConfigKey = 'SMTP.HOST')
    INSERT INTO dbo.SystemConfigs (ConfigKey, ConfigGroup, ConfigValue, Description) VALUES
    ('SMTP.HOST', 'EMAIL', '', N'Máy chủ SMTP gửi email tự động (VD: smtp.gmail.com)'),
    ('SMTP.PORT', 'EMAIL', '587', N'Cổng kết nối SMTP (587 cho STARTTLS hoặc 465 cho SSL)'),
    ('SMTP.USER', 'EMAIL', '', N'Tài khoản email gửi thông báo hệ thống'),
    ('SMTP.FROM', 'EMAIL', N'Công văn số QNU <no-reply@qnu.edu.vn>', N'Tên và địa chỉ hiển thị người gửi email');
GO
