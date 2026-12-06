# Hướng dẫn Triển khai Cloud Miễn phí Trọn đời (Không cần Thẻ / Không cần Tài khoản Sinh viên Microsoft)

Hệ thống **Công văn số QNU** hỗ trợ **CSDL kép (`mssql` trên Windows local & `postgres` trên Cloud)** thông qua [db.js](../../server/src/config/db.js), [postgresCompat.js](../../server/src/config/postgresCompat.js) và [autoMigrate.js](../../server/src/config/autoMigrate.js).

Mọi chỉnh sửa về sau chỉ cần `git commit` + `git push origin main`: nền tảng Cloud tự động build lại [Dockerfile](../../Dockerfile) và tự động chạy migration mới nhất vào CSDL.

---

## Kiến trúc khuyên dùng (Miễn phí 100%, không cần thẻ tín dụng, gửi Gmail SMTP bình thường)
- **Database Cloud:** **Neon (`neon.tech`)** — PostgreSQL miễn phí trọn đời, đăng nhập 1 chạm bằng GitHub, không đòi thẻ ngân hàng. *(Hoặc Supabase Free / Render Free Postgres).*
- **Web App Cloud:** **Koyeb (`app.koyeb.com`)** — Miễn phí trọn đời, đăng nhập bằng GitHub, mở cổng SMTP `587` để gửi Gmail bình thường, hỗ trợ Auto-deploy khi `git push`.

---

## Phần 1: Tạo Cơ sở dữ liệu PostgreSQL miễn phí trên Neon (1 phút)

1. Mở [neon.tech](https://neon.tech/) -> bấm **Sign up** -> đăng nhập thẳng bằng **GitHub**.
2. Tạo Project mới: đặt tên `cong-van-so-qnu` (Region chọn **Singapore (`aws-ap-southeast-1`)** cho nhanh từ Việt Nam).
3. Ngay màn hình **Connection Details**, bấm **Copy** chuỗi kết nối dạng:  
   `postgresql://neondb_owner:...@ep-xxxx.ap-southeast-1.aws.neon.tech/neondb?sslmode=require`  
   *(Đây chính là giá trị của biến **`DATABASE_URL`**).*

---

## Phần 2: Triển khai Web lên Koyeb & Lấy Link Web công khai

1. Mở [app.koyeb.com](https://app.koyeb.com/) -> đăng nhập bằng **GitHub**.
2. Bấm **Create Service** -> chọn **GitHub** -> chọn repo `THXDHTTT-QLCVQNU`, nhánh **`main`**.
3. Mục **Builder**: chọn **`Dockerfile`**.
4. Mục **Instance**: chọn **`Free`**.
5. Mục **Environment variables** -> khai báo:
   - `NODE_ENV` = `production`
   - `PORT` = `5050`
   - `DB_CLIENT` = `postgres`
   - `DB_AUTO_MIGRATE` = `true`
   - `DATABASE_URL` = *(dán chuỗi `postgresql://...` vừa copy từ Neon ở Phần 1)*
   - `JWT_ACCESS_SECRET` = *(chuỗi bí mật >= 32 ký tự)*
   - `JWT_REFRESH_SECRET` = *(chuỗi bí mật khác >= 32 ký tự)*
   - `SMTP_HOST` = `smtp.gmail.com`
   - `SMTP_PORT` = `587`
   - `SMTP_SECURE` = `false`
   - `SMTP_USER` = `tnghia0377.205@gmail.com` *(hoặc Gmail đã bật App Password)*
   - `SMTP_PASS` = `<16-ky-tu-google-app-password>`
   - `SMTP_FROM` = `Công văn số QNU <tnghia0377.205@gmail.com>`
6. Mục **Exposed ports**: đặt Port **`5050`**, Protocol **`HTTP`**, Health check path `/api/health`.
7. Bấm **Deploy** -> đợi **2–4 phút**.
   - Lần khởi động đầu tiên, hệ thống tự chạy [00_schema_pg.sql](../../database/postgres/00_schema_pg.sql) và nạp sẵn toàn bộ tài khoản/công văn mẫu lên Neon PostgreSQL.
8. Khi trạng thái chuyển **`Healthy`**, mở link `https://...koyeb.app` và bổ sung biến `APP_PUBLIC_URL` = link đó trên Koyeb -> **Redeploy**.

---

## Phần 3: Tự động Đồng bộ khi Chỉnh sửa Hệ thống sau này

1. Sửa giao diện (`client/`) hoặc backend (`server/`), chạy kiểm thử ở máy local:
   `cd server && node scripts/verifyAll.js`
2. Đẩy lên GitHub:
   `git add . && git commit -m "..." && git push origin main`
3. Koyeb tự động kéo bản mới, build lại Frontend + Backend trong 2–4 phút. Nếu có thay đổi cấu trúc bảng CSDL, bổ sung script SQL theo thứ tự vào `database/postgres/` (và `database/` nếu chạy cả SQL Server local) để [autoMigrate.js](../../server/src/config/autoMigrate.js) tự áp dụng.
