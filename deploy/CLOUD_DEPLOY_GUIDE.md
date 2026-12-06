# Hướng dẫn Triển khai Cloud Miễn phí 100% (Render + Neon PostgreSQL + Google Apps Script Mail)

Kiến trúc này **KHÔNG cần thẻ ngân hàng**, **KHÔNG cần tài khoản Microsoft Student**, hoạt động trơn tru trên dải IP Việt Nam và **tự động đồng bộ mỗi khi bạn `git push origin main`**:

- **Cơ sở dữ liệu:** **Neon (`neon.tech`)** — PostgreSQL miễn phí trọn đời (đăng nhập bằng GitHub).
- **Web App (Frontend + API):** **Render (`render.com`)** — Miễn phí, hỗ trợ `Dockerfile` + Auto-Deploy từ GitHub.
- **Gửi Gmail trên Render Free:** **Google Apps Script HTTPS Relay (`MAIL_WEBHOOK_URL`)** — gọi qua HTTPS cổng 443 (vì Render Free chặn cổng SMTP 25/465/587), gửi trực tiếp từ Gmail cá nhân của bạn tới mọi email người nhận.

---

## Phần 1: Lấy chuỗi `DATABASE_URL` từ Neon
*(Chọn Project Region **Singapore**, bấm `Copy connection strings` và chỉ tách phần `postgresql://neondb_owner:...@...sslmode=require&channel_binding=require`).*

---

## Phần 2: Triển khai lên Render (`dashboard.render.com`)

1. Truy cập [dashboard.render.com](https://dashboard.render.com/) -> **Sign up / Continue with GitHub**.
2. Bấm **New +** -> chọn **Web Service** -> chọn repo **`THXDHTTT-QLCVQNU`** -> bấm **Connect**.
3. Điền thông số dịch vụ:
   - **Name**: `cong-van-so-qnu`
   - **Region**: **Singapore**
   - **Branch**: `main`
   - **Language / Runtime**: **`Docker`** *(Render tự nhận `Dockerfile` ở thư mục gốc)*
   - **Instance Type**: **`Free`**
4. Cuộn xuống mục **Environment Variables** -> bấm **Add Environment Variable** và thêm:
   - `NODE_ENV` = `production`
   - `PORT` = `5050`
   - `DB_CLIENT` = `postgres`
   - `DB_AUTO_MIGRATE` = `true`
   - `DATABASE_URL` = *(dán chuỗi `postgresql://...` từ Neon)*
   - `JWT_ACCESS_SECRET` = `QNU_Access_Secret_2026_ChangeMe_9f8e7d6c5b4a`
   - `JWT_REFRESH_SECRET` = `QNU_Refresh_Secret_2026_ChangeMe_1a2b3c4d5e6f`
   - `MAIL_WEBHOOK_URL` = *(nếu muốn gửi mail trên Render Free — xem Phần 3)*
   - `MAIL_WEBHOOK_SECRET` = *(chuỗi bí mật tự đặt, VD: `QnuMail2026`)*
5. Mục **Advanced -> Health Check Path**: nhập `/api/health`.
6. Bấm **Deploy Web Service** -> đợi 3–5 phút để Render build Docker và tự khởi tạo bảng + dữ liệu mẫu lên Neon.
7. Khi hiện chữ **Live** với link `https://cong-van-so-qnu-xxxx.onrender.com`, bấm vào link để dùng và thêm biến `APP_PUBLIC_URL` = link đó trên Render.

---

## Phần 3: Bật gửi Gmail miễn phí trên Render Free (Google Apps Script - 2 phút)
*(Bắt buộc dùng HTTPS thay SMTP vì Render Free chặn cổng 587 outbound)*

1. Mở [script.google.com](https://script.google.com/) bằng đúng Gmail gửi thư của bạn (`tnghia0377.205@gmail.com`) -> bấm **New project**.
2. Xóa code mẫu và dán đoạn sau:
```javascript
function doPost(e) {
  const data = JSON.parse(e.postData.contents);
  if (data.secret !== 'QnuMail2026') {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: 'Unauthorized' })).setMimeType(ContentService.MimeType.JSON);
  }
  MailApp.sendEmail({
    to: data.to,
    subject: data.subject,
    body: data.text || '',
    htmlBody: data.html || '',
    name: 'Công văn số QNU'
  });
  return ContentService.createTextOutput(JSON.stringify({ ok: true })).setMimeType(ContentService.MimeType.JSON);
}
```
3. Bấm **Deploy -> New deployment -> Select type: Web app**:
   - **Execute as**: `Me`
   - **Who has access**: **`Anyone`**
   - Bấm **Deploy** -> cấp quyền gửi Gmail -> copy URL `https://script.google.com/macros/s/.../exec`.
4. Dán URL này vào biến **`MAIL_WEBHOOK_URL`** và `QnuMail2026` vào **`MAIL_WEBHOOK_SECRET`** trên Render!
