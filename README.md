# Công văn số QNU — Hệ thống Quản lý Văn bản Điện tử (Trường Đại học Quy Nhơn)

## Kiến trúc 3 tầng
- **Frontend:** ReactJS + Vite + Tailwind CSS (`client/`)
- **Backend:** Node.js + Express.js RESTful API (`server/`)
- **Database:** Microsoft SQL Server 2022 (`database/01_schema.sql`, `CongVanSoQNU`)

## Tài khoản mẫu (Mật khẩu)
| Vai trò | Tài khoản | Mật khẩu | Ghi chú |
| :--- | :--- | :--- | :--- |
| **ADMIN** | `admin` | `Admin@QNU2026` | Toàn quyền quản trị & **duy nhất được xem Nhật ký thao tác** |
| **VAN_THU** | `vanthu_qnu` | `Qnu@2026` | Tiếp nhận, vào sổ, cấp số, phát hành & lưu trữ |
| **LANH_DAO** | `lanhdao_qnu` | `Qnu@2026` | Chỉ đạo, phân công, phê duyệt & ký số |
| **CHUYEN_VIEN** | `chuyenvien_qnu` | `Qnu@2026` | Nhận nhiệm vụ, xử lý, soạn dự thảo, báo cáo |

## Hướng dẫn khởi chạy
1. **Cơ sở dữ liệu SQL Server 2022 (SSMS 2022):**
   - Mở `database/01_schema.sql` trong SSMS 2022 và chạy để tạo CSDL `CongVanSoQNU` (đã được khởi tạo sẵn).
   - Chạy seed dữ liệu mẫu (nếu cần làm mới): `cd server && npm run seed`
2. **Backend API (port 5050):**
   ```powershell
   cd C:\THXDHTTT_QLCV\server
   npm run dev
   ```
3. **Frontend (port 5173):**
   ```powershell
   cd C:\THXDHTTT_QLCV\client
   npm run dev
   ```
Truy cập: `http://localhost:5173`
