-- ============================================================================
-- HỆ THỐNG CÔNG VĂN SỐ QNU - T-SQL Seed Script tham khảo cho SSMS 2022
-- Lưu ý: Khuyến nghị chạy `npm run seed` trong thư mục server/ để tự động băm
-- mật khẩu bằng bcryptjs và khởi tạo đầy đủ dữ liệu mẫu.
-- ============================================================================
USE [CongVanSoQNU];
GO

IF NOT EXISTS (SELECT 1 FROM dbo.Roles WHERE Code = 'ADMIN')
INSERT INTO dbo.Roles (Code, Name, Description) VALUES
('ADMIN', N'Quản trị viên hệ thống', N'Quản trị tài khoản, phân quyền, đơn vị, nhật ký kiểm toán và bảo mật'),
('VAN_THU', N'Văn thư', N'Tiếp nhận, đăng ký, cấp số, kiểm tra thể thức, phát hành và lưu trữ văn bản'),
('LANH_DAO', N'Lãnh đạo', N'Chỉ đạo, phân công xử lý, phê duyệt và ký số văn bản theo thẩm quyền'),
('CHUYEN_VIEN', N'Chuyên viên', N'Tiếp nhận nhiệm vụ, xử lý, soạn thảo dự thảo và báo cáo kết quả');
GO
