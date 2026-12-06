# Hướng dẫn Triển khai Miễn phí 24/7 (Koyeb + Azure SQL Free) & Tự động Đồng bộ khi Chỉnh sửa

Hệ thống **Công văn số QNU** đã được đóng gói sẵn để chạy hợp nhất cả Frontend (`client/dist`) và Backend API (`/api/*`) trong **1 dịch vụ duy nhất** qua [Dockerfile](../../Dockerfile), đồng thời tích hợp [autoMigrate.js](../../server/src/config/autoMigrate.js) để tự động áp dụng các file SQL trong `database/` và khởi tạo dữ liệu mẫu trên Cloud SQL Server.

---

## Phần 1: Tạo Cơ sở dữ liệu SQL Server Miễn phí (Azure for Students)
*(Không cần thẻ tín dụng — chỉ cần email sinh viên `.edu.vn`)*

1. Đăng ký gói **Azure for Students** tại `https://azure.microsoft.com/en-us/free/students`.
2. Vào **Azure Portal** -> tìm **SQL databases** -> bấm **Create**:
   - **Want to try Azure SQL Database for free?**: chọn **Apply offer** (gói Free: 32 GB lưu trữ + 100.000 vCore-giây/tháng).
   - **Database name**: `CongVanSoQNU`.
   - **Server -> Create new**: tạo tên server (VD `qnu-sql-server`), chọn **Use SQL authentication**, đặt **Server admin login** và **Password** -> ghi nhớ 2 thông số này.
3. Sau khi tạo xong DB -> vào mục **Networking / Firewalls** của SQL Server vừa tạo -> tick bật **Allow Azure services and resources to access this server** và thêm rule `0.0.0.0` - `255.255.255.255` (để container Koyeb truy cập được).
4. Ghi lại 4 thông số kết nối:
   - `DB_SERVER`: `<ten-server>.database.windows.net`
   - `DB_NAME`: `CongVanSoQNU`
   - `DB_USER`: `<admin-login>`
   - `DB_PASSWORD`: `<password>`

---

## Phần 2: Triển khai Web lên Koyeb Miễn phí (Mở cổng SMTP 587 để gửi Gmail)
*(Khuyến nghị dùng Koyeb thay vì Render Free vì Koyeb Free không chặn cổng SMTP 587 của Gmail)*

1. Truy cập `https://app.koyeb.com` -> đăng nhập bằng **GitHub**.
2. Bấm **Create Web Service** -> chọn **GitHub** -> chọn repository `THXDHTTT-QLCVQNU`, nhánh **`main`**.
3. **Bật Auto-deploy**: đảm bảo tùy chọn **Auto deploy on push** đang bật (mặc định bật) để sau này bạn sửa code và `git push` là Koyeb tự động đồng bộ lại ngay.
4. Tại mục **Builder**: chọn **Dockerfile** (Koyeb sẽ tự nhận `Dockerfile` ở thư mục gốc).
5. Tại mục **Instance**: chọn gói **Free** (`512MB RAM`).
6. Tại mục **Environment variables** -> điền các biến sau:
   - `NODE_ENV` = `production`
   - `PORT` = `5050` *(và tại mục **Ports** bên dưới khai báo port `5050`)*
   - `DB_AUTH_MODE` = `sql`
   - `DB_AUTO_MIGRATE` = `true`
   - `DB_ENCRYPT` = `true`
   - `DB_SERVER` = `<ten-server>.database.windows.net`
   - `DB_PORT` = `1433`
   - `DB_NAME` = `CongVanSoQNU`
   - `DB_USER` = `<admin-login>`
   - `DB_PASSWORD` = `<password>`
   - `JWT_ACCESS_SECRET` = *(chuỗi ngẫu nhiên dài >= 32 ký tự)*
   - `JWT_REFRESH_SECRET` = *(chuỗi ngẫu nhiên khác >= 32 ký tự)*
   - `SMTP_HOST` = `smtp.gmail.com`
   - `SMTP_PORT` = `587`
   - `SMTP_SECURE` = `false`
   - `SMTP_USER` = `tnghia0377.205@gmail.com` *(hoặc Gmail gửi thư bạn đã bật App Password)*
   - `SMTP_PASS` = `<16 ky tu Google App Password>`
   - `SMTP_FROM` = `Công văn số QNU <tnghia0377.205@gmail.com>`
7. Bấm **Deploy**. Ở lần chạy đầu tiên:
   - Hệ thống tự build Frontend + Backend trong ~2 phút.
   - Server tự chạy `01_schema.sql`, `03_migration_v2.sql`, `05_migration_v3.sql` và tự seed tài khoản/công văn mẫu vào Azure SQL (`AutoMigrate`).
8. Sau khi Deploy xong và nhận được URL (dạng `https://cong-van-so-qnu-xxx.koyeb.app`), bạn thêm 1 biến môi trường:
   - `APP_PUBLIC_URL` = `https://<url-koyeb-cua-ban>` (để link đăng nhập trong email trỏ đúng lên cloud).

---

## Phần 3: Quy trình Chỉnh sửa & Tự động Đồng bộ sau này

1. **Khi sửa code Giao diện (`client/`) hoặc Backend (`server/`):**
   - Chỉnh sửa và kiểm tra ở máy local (`npm run verify`).
   - Chỉ cần `git commit` và `git push origin main` lên GitHub.
   - Koyeb tự động kéo commit mới, chạy `Dockerfile` build lại `client/dist` + `server`, khởi động phiên bản mới trong **2–4 phút**.
2. **Khi chỉnh sửa / nâng cấp Cấu trúc CSDL (`database/`):**
   - Tạo file mới theo thứ tự, ví dụ `database/06_migration_v4.sql` (viết kiểm tra `IF COL_LENGTH(...) IS NULL` hoặc `IF OBJECT_ID(...) IS NULL` để an toàn chạy lại).
   - Commit & `git push origin main`.
   - Khi Koyeb khởi động phiên bản mới, `AutoMigrate` tự kiểm tra bảng `dbo.SchemaMigrations` và **tự động thực thi file `.sql` mới lên Azure SQL Database** (lưu SHA-256 tránh chạy trùng).
3. **Lưu ý về Tệp đính kèm (`storage/attachments`):**
   - Trên gói Free của Koyeb/Render, ổ đĩa container được tạo mới mỗi lần deploy. Với môi trường kiểm thử dùng lâu dài không mất file đính kèm cũ, có thể gắn thêm Persistent Volume và trỏ biến `STORAGE_DIR=/data/storage`.
