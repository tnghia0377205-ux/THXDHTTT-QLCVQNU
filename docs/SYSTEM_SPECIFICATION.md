# ĐẶC TẢ HỆ THỐNG CÔNG VĂN SỐ QNU (TRƯỜNG ĐẠI HỌC QUY NHƠN)
*Tài liệu đồng nhất 100% với mã nguồn triển khai tại `C:\THXDHTTT_QLCV`.*

---

## 1. Kiến trúc 3 tầng & Bảo mật nhiều lớp
```mermaid
flowchart LR
  User["Trình duyệt (4 vai trò)"] -->|"HTTPS / Reverse Proxy"| Nginx["Nginx / Vite"]
  Nginx -->|"/api/* + SSE"| API["Node.js + Express REST API"]
  API -->|"Helmet, CORS, RateLimit, Zod, JWT+TOTP, RBAC+ABAC"| Core["Services & State Machine"]
  Core -->|"Tham số hóa + Transaction"| SQL["Microsoft SQL Server 2022 (CongVanSoQNU)"]
  Core -->|"SHA-256 + File Scan"| Files["Private Storage (server/storage/attachments)"]
```

## 2. Ma trận phân quyền chuẩn (RBAC + ABAC + Delegations)
| Chức năng | ADMIN | VAN_THU | LANH_DAO | CHUYEN_VIEN |
| :--- | :---: | :---: | :---: | :---: |
| Quản trị tài khoản, đơn vị, cấu hình, sao lưu | Có | Không | Không | Không |
| Xem & kiểm chứng Audit Log / Security Events | Có | Không | Không | Không |
| Tiếp nhận & đăng ký văn bản đến (`CHO_TIEP_NHAN`) | Không | Có | Không | Không |
| Soạn thảo dự thảo văn bản đi (`DU_THAO`) | Không | Theo NV | Theo NV | Có |
| Phân công / điều chuyển nhiệm vụ | Không | Theo ủy quyền | Có | Không |
| Phê duyệt dự thảo / kết quả & Ký số RSA-SHA256 | Không | Không | Có | Không |
| Cấp số nguyên tử & Phát hành / Thu hồi / Lưu trữ | Không | Có | Thu hồi (cùng VT) | Không |
| Đọc văn bản `MAT` / `TOI_MAT` / `TUYET_MAT` | Không mặc nhiên | `MAT` + `TOI_MAT` đơn vị | Có | Không |

## 3. State Machine chuẩn hóa
```mermaid
stateDiagram-v2
  [*] --> CHO_TIEP_NHAN: Văn thư đăng ký đến
  CHO_TIEP_NHAN --> DA_TIEP_NHAN: VAN_THU
  DA_TIEP_NHAN --> CHO_PHAN_CONG: VAN_THU
  CHO_PHAN_CONG --> DANG_XU_LY: LANH_DAO phân công
  DANG_XU_LY --> CHO_XAC_NHAN: CHUYEN_VIEN báo cáo
  CHO_XAC_NHAN --> DA_HOAN_THANH: LANH_DAO (đủ CHU_TRI)
  CHO_XAC_NHAN --> YEU_CAU_XU_LY_LAI: LANH_DAO (+ lý do)
  YEU_CAU_XU_LY_LAI --> CHO_XAC_NHAN: CHUYEN_VIEN gửi lại
  DA_HOAN_THANH --> LUU_TRU: VAN_THU
```

```mermaid
stateDiagram-v2
  [*] --> DU_THAO: Soạn thảo đi
  DU_THAO --> CHO_PHE_DUYET: Trình duyệt
  CHO_PHE_DUYET --> DA_PHE_DUYET: LANH_DAO (đủ cấp duyệt)
  CHO_PHE_DUYET --> YEU_CAU_CHINH_SUA: LANH_DAO (+ lý do)
  YEU_CAU_CHINH_SUA --> CHO_PHE_DUYET: Trình lại
  DA_PHE_DUYET --> DA_KY: LANH_DAO (RSA-SHA256 + VersionLock)
  DA_KY --> DA_PHAT_HANH: VAN_THU (Cấp số nguyên tử)
  DA_PHAT_HANH --> THU_HOI: VAN_THU / LANH_DAO (+ lý do)
  DA_PHAT_HANH --> LUU_TRU: VAN_THU
```

## 4. Từ điển dữ liệu & Thực thể chính (`CongVanSoQNU`)
- **Định danh & nhân sự:** `StaffRegistry`, `Users` (Unique Index `StaffCode`, `Username`, `Email`, `Phone` chuẩn E.164), `Departments`, `DepartmentHistory`, `Roles`, `Permissions`, `RolePermissions`, `UserRoles`, `UserSessions`, `IdentityVerifications`, `Delegations`.
- **Văn bản & quy trình:** `DocumentSequences`, `DocumentTemplates`, `Documents` (`RowVer`), `DocumentVersions`, `DocumentAttachments` (`Sha256Hash`), `DocumentProcessing` (`RowVer`), `DocumentProcessingHistory`, `DocumentApprovals`, `DocumentSignatures` (`RSA-SHA256`, `PublicKeyPem`), `DocumentRecipients`, `DocumentDispatches`, `DocumentStatusHistory`.
- **Giám sát & vận hành:** `Notifications` (SSE + DB), `SecurityEvents`, `AuditLogs` (chuỗi băm `PrevHash`/`EntryHash` + trigger `TR_AuditLogs_Immutable`), `SystemConfigs`, `BackupRecords`.

## 5. Nhóm API chính (`/api`)
- `/api/auth`: `login`, `refresh` (HttpOnly cookie + rotation), `logout`, `logout-all`, `change-password` (bắt buộc ở Backend), `forgot-password`, `reset-password-token`, `request-verification`, `verify-identity`, `mfa/setup`, `mfa/confirm`, `mfa/disable`, `sessions`.
- `/api/users`: `directory`, `staff-registry`, `sessions/all`, CRUD người dùng (mật khẩu ngẫu nhiên 1 lần), `status`, `reset-password`, `history`.
- `/api/documents`: `templates`, `suggest-number`, `check-duplicate`, CRUD, `create-revision`, `transition`, `verify-signatures`, `resend-dispatch`, `confirm-receipt`, `attachments` (upload/download private/delete), `export/excel`, `export/pdf`.
- `/api/tasks`: `GET /`, `assign`, `reassign`, `acknowledge`, `progress`, `return`, `request-extension`, `review-extension`, `review-result`, `history`.
- `/api/admin`: `delegations`, `system-health`, `configs`, `backups` (`BACKUP DATABASE` + `RESTORE VERIFYONLY`).
- `/api/audit-logs`: `GET /`, `verify-chain`, `export` (CSV), `security-events` (CHỈ `ADMIN`).
- `/api/notifications`: `GET /`, `stream` (SSE), `read`, `read-all`.
- `/api/dashboard`, `/api/archive`, `/api/departments`, `/api/ai`.

## 6. Ghi chú triển khai thực tế
- **Chữ ký số:** Hỗ trợ xác minh chữ ký số RSA-SHA256 (`PublicKeyPem` + `SignedDigest`) và tham số chữ ký rời từ thiết bị USB Token / Remote CA; khi chưa kết nối HSM/USB Token vật lý, hệ thống dùng cặp khóa RSA-2048 phiên trong bộ nhớ (không lưu private key vào CSDL).
- **Kênh OTP Email/SMS:** Khi chưa cấu hình biến môi trường SMTP/SMS Gateway thực tế, hệ thống lưu mã OTP băm bằng `bcrypt` trong `IdentityVerifications` và không trả mã OTP trong API response.
- **Sao lưu & phục hồi:** Thực hiện trực tiếp `BACKUP DATABASE [CongVanSoQNU]` và `RESTORE VERIFYONLY` từ giao diện Admin; khuyến nghị kết hợp lịch sao lưu 3-2-1 và mã hóa ổ đĩa/bản sao trên máy chủ production.
