# DESIGN MASTER — Công văn số QNU (Trường Đại học Quy Nhơn)

## 1. Visual Identity (Cơ sở từ giao diện mẫu QNU DocFlow)
- **Brand:** `Công văn số QNU` (logo pill xanh `#2563EB` + biểu tượng văn bản, phụ đề `Trường Đại học Quy Nhơn`).
- **Layout:** Bố cục hành chính 3 vùng rõ ràng:
  1. **Left Fixed Sidebar (`w-64`, nền `#0F172A`):** Nhóm `QUẢN LÝ HỆ THỐNG` với icon line-art sắc nét (`lucide-react`), mục đang chọn dùng pill `#1E293B` + viền tinh tế + text trắng. Mục **`Nhật ký thao tác`** chỉ render khi `role === 'ADMIN'`.
  2. **Top Header Bar (`h-16`, nền `#FFFFFF`, border-bottom `#E2E8F0`):** Tiêu đề `Hệ thống quản lý văn bản` / `Trường Đại học Quy Nhơn`, thanh tìm kiếm tổng thể (`Tìm kiếm công văn, số hiệu...`), chuông thông báo thời gian thực (badge số chưa đọc), menu tài khoản (đổi mật khẩu, xác minh định danh/MFA, quản lý phiên thiết bị, đăng xuất).
  3. **Main Canvas (`bg-[#F8FAFC]`):** Thẻ trắng (`bg-white rounded-xl border border-slate-200/80 shadow-sm`), khoảng thở thoáng, bảng dữ liệu dễ quét.

## 2. Semantic Palette & Badges
- **Primary Action:** `#2563EB` (`blue-600`, hover `#1D4ED8`).
- **Độ khẩn:** `THUONG` (slate), `KHAN` (amber), `HOA_TOC` (rose/red).
- **Độ mật:** `THUONG` (slate), `MAT` (orange + icon Lock), `TOI_MAT` (red + icon ShieldAlert).
- **Hành động Audit Log:** `LOGIN_SUCCESS` (emerald), `SYSTEM_INIT` (violet), `CREATE`/`UPDATE` (blue), `DELETE`/`UNAUTHORIZED_ACCESS`/`LOGIN_FAILED` (rose), `APPROVE`/`SIGN` (indigo).

## 3. Anti-Patterns Tránh Tuyệt Đối
- Không dùng gradient tím/hồng lòe loẹt làm loãng tính nghiêm túc của hệ thống hành chính đại học.
- Không hiển thị nút/tab mà người dùng không có quyền (đồng bộ RBAC/ABAC giữa FE & BE; `Nhật ký thao tác` tuyệt đối ẩn với mọi vai trò ngoài `ADMIN`).
- Không cho phép thao tác quan trọng (vô hiệu hóa tài khoản, ký số, từ chối, phê duyệt, thu hồi phiên) thiếu modal xác nhận.
