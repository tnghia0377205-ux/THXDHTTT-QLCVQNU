-- ============================================================================
-- MIGRATION DỮ LIỆU TỪ QNU_DocFlow_Live SANG CongVanSoQNU (An toàn & Bảo toàn dữ liệu)
-- Quy trình khuyến nghị (Section II.18):
--   1. Sao lưu cả QNU_DocFlow_Live và CongVanSoQNU trước khi chạy.
--   2. Thực hiện trong Transaction để tự rollback nếu phát hiện lỗi toàn vẹn.
--   3. Không xóa CSDL QNU_DocFlow_Live trước khi nghiệm thu hoàn tất.
-- ============================================================================
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
GO

-- Bước 1: Sao lưu an toàn (cần quyền disk write trên thư mục backup SQL Server)
-- BACKUP DATABASE [QNU_DocFlow_Live] TO DISK = N'C:\THXDHTTT_QLCV\backups\QNU_DocFlow_Live_pre_migration.bak' WITH INIT;
-- BACKUP DATABASE [CongVanSoQNU] TO DISK = N'C:\THXDHTTT_QLCV\backups\CongVanSoQNU_pre_migration.bak' WITH INIT;

IF DB_ID(N'QNU_DocFlow_Live') IS NULL
BEGIN
    RAISERROR(N'Không tìm thấy CSDL nguồn QNU_DocFlow_Live.', 16, 1);
    RETURN;
END
GO

USE [CongVanSoQNU];
GO

-- Bước 2: Đối soát số lượng bản ghi trước migration
SELECT
  (SELECT COUNT(*) FROM QNU_DocFlow_Live.dbo.Departments) AS SrcDepartments,
  (SELECT COUNT(*) FROM QNU_DocFlow_Live.dbo.Users) AS SrcUsers,
  (SELECT COUNT(*) FROM QNU_DocFlow_Live.dbo.Documents) AS SrcDocuments,
  (SELECT COUNT(*) FROM QNU_DocFlow_Live.dbo.DocumentProcessing) AS SrcTasks,
  (SELECT COUNT(*) FROM QNU_DocFlow_Live.dbo.AuditLogs) AS SrcAuditLogs;
GO

-- Bước 3: Chuyển đổi mẫu an toàn (bỏ qua các bản ghi trùng mã đơn vị / tài khoản để không đè dữ liệu đang dùng)
BEGIN TRANSACTION;
BEGIN TRY
    -- 3.1 Departments
    INSERT INTO dbo.Departments (Code, Name, UnitType, IsActive)
    SELECT
        LEFT(UPPER(REPLACE(COALESCE(NULLIF(LTRIM(RTRIM(src.Code)), ''), CONCAT('UNIT_', src.DepartmentId)), ' ', '_')), 30),
        src.Name,
        N'Phòng ban',
        1
    FROM QNU_DocFlow_Live.dbo.Departments src
    WHERE NOT EXISTS (SELECT 1 FROM dbo.Departments dst WHERE dst.Name = src.Name);

    -- Ghi nhận đối soát sau chuyển đổi
    SELECT
      (SELECT COUNT(*) FROM dbo.Departments) AS DstDepartments,
      (SELECT COUNT(*) FROM dbo.Users) AS DstUsers,
      (SELECT COUNT(*) FROM dbo.Documents) AS DstDocuments;

    COMMIT TRANSACTION;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
    THROW;
END CATCH;
GO
