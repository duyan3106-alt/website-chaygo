# CHAYGO.ORDER (v2.3.0)

Hệ thống quản lý nội bộ hoạt động kinh doanh order hàng quốc tế (**Pinduoduo, Taobao, 1688, Olive Young** và các sàn khác) dành riêng cho 3 quản trị viên:
1. **Duy An** (`duyan3112@gmail.com`)
2. **Thu Hà** (`hoangtranthuhavt@gmail.com`)
3. **Thảo Vy** (`thaobyvy3010@gmail.com`)

---

## 1. Cấu trúc dự án

```text
CHAYGO.ORDER/
├── index.html                    # Entry point, PWA meta & load ES Modules
├── manifest.json                 # Web App Manifest (PWA)
├── service-worker.js             # Service Worker (Network-first + Offline fallback)
├── env.example.js                # Mẫu cấu hình Supabase công khai cho Frontend
├── .env.example                  # Mẫu biến môi trường cho script khởi tạo Admin (chỉ chạy local)
├── assets/
│   ├── images/logo.jpg           # Logo chính thức của CHAYGO.ORDER
│   └── icons/                    # Icon PWA, iPhone apple-touch-icon, favicon & default-avatar.svg
├── css/                          # tokens.css, style.css, components.css, responsive.css
├── js/
│   ├── app.js, auth.js, config.js, navigation.js, state.js, utils.js
│   ├── core/                     # calculations, inventory, ledger, vietqr, receipt, address-parser, password-policy, reset-service
│   ├── db/                       # database.js, local-adapter.js, supabase-adapter.js
│   ├── ui/                       # icons.js, overlay.js, charts.js, avatar.js
│   └── modules/                  # dashboard, pos, invoices, orders, products, customers, pricing,
│                                 # finance, transactions, cash-funds, capital, profit-distribution, settings
├── supabase/
│   ├── migrations/               # 001, 002, 003 (Schema, RLS 3 admin, tồn kho âm, avatar & Reset 3/3)
│   └── provision-admins.mjs      # Script tạo 3 tài khoản Admin ban đầu trên Supabase Auth
└── tests/                        # test-runner.html & business-logic.test.js (26 bài kiểm thử tự động)
```

---

## 2. Chạy dự án trên máy (Local Development)

Vì dự án sử dụng JavaScript ES Modules, hãy mở qua HTTP server cục bộ:

```bash
cd CHAYGO.ORDER
cp env.example.js env.js          # Tùy chọn: tránh cảnh báo 404 env.js trên Console
python3 -m http.server 8080
```

Truy cập `http://localhost:8080`:
- **Bước 1:** Chọn 1 trong 3 tài khoản Admin (Avatar, Tên, Email).
- **Bước 2:** Nhập mật khẩu mặc định ban đầu `admin2026`.
- **Bước 3:** Bắt buộc đổi sang mật khẩu cá nhân mới (đủ 5 điều kiện: ≥ 8 ký tự, chữ hoa, chữ thường, số, ký tự đặc biệt) rồi vào Dashboard.
- **Chạy bộ kiểm thử tự động (26 bài test):** Mở `http://localhost:8080/tests/test-runner.html` hoặc chạy `node tests/business-logic.test.js`.

---

## 3. Triển khai Database dùng chung & Bảo mật trên Supabase

### Bước 1: Chạy 3 file Migration SQL theo đúng thứ tự
Mở **Supabase Dashboard → SQL Editor → New query**, chạy lần lượt:
1. `supabase/migrations/001_initial_schema.sql` — 14 bảng, `ENABLE + FORCE ROW LEVEL SECURITY` cho 3 admin, Realtime.
2. `supabase/migrations/002_update_inventory_pricing_soft_delete.sql` — Tồn kho âm, xóa mềm khách/SP, công thức giá mới (`4,100 / +1 CNY / 12,000`).
3. `supabase/migrations/003_admin_avatars_and_reset_workflow.sql` — Avatar riêng từng admin, RPC màn hình đăng nhập & quy trình Reset Data đồng thuận 3/3 Admin trong PostgreSQL transaction.

### Bước 2: Khởi tạo 3 tài khoản Auth (mật khẩu mặc định `admin2026`)
* **Cách A (Script tự động — cần Node.js ≥ 18):**
  ```bash
  cp .env.example .env
  # Điền SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, INITIAL_ADMIN_PASSWORD=admin2026 vào .env
  node --env-file=.env supabase/provision-admins.mjs
  ```
* **Cách B (Thủ công trên Dashboard):**
  Vào **Authentication → Users → Add user**, tạo từng email trong 3 Admin với mật khẩu `admin2026` và bật **Auto Confirm User**.

### Bước 3: Khóa đăng ký công khai
Vào **Authentication → Providers → Email** → tắt **Allow new users to sign up**.

### Bước 4: Kết nối Frontend với Supabase
- **Cách 1 (File `env.js` khi deploy):** Điền `SUPABASE_URL` và `SUPABASE_ANON_KEY` (khóa công khai) vào `env.js`. **TUYỆT ĐỐI KHÔNG** đưa `SUPABASE_SERVICE_ROLE_KEY` vào `env.js` hoặc frontend.
- **Cách 2 (Trực tiếp trên giao diện):** Vào **Cài đặt → Dữ liệu → Kết nối Supabase**.

---

## 4. Hướng dẫn Deploy lên Production (HTTPS — bắt buộc cho PWA & iPhone)

Dự án là **Static Web App thuần (không cần bước build)**, có thể deploy miễn phí trong 2 phút:

* **Cloudflare Pages / Netlify / Vercel:**
  1. Đẩy thư mục `CHAYGO.ORDER` lên một repository GitHub **Private** (đảm bảo `.gitignore` bỏ qua `.env` và `env.js`).
  2. Kết nối repository vào Cloudflare Pages / Netlify / Vercel với **Build command:** để trống, **Output directory:** `.` (thư mục gốc chứa `index.html`).
  3. Tạo `env.js` bằng build command ngắn nếu muốn nạp từ Environment Variables của host (chỉ dùng `SUPABASE_URL` và `SUPABASE_ANON_KEY`):
     ```bash
     printf 'window.__CHAYGO_ENV__={SUPABASE_URL:"%s",SUPABASE_ANON_KEY:"%s"};
' "$SUPABASE_URL" "$SUPABASE_ANON_KEY" > env.js
     ```
  4. Hoặc để trống bước tạo `env.js` và nhập kết nối 1 lần trong **Cài đặt → Dữ liệu → Kết nối Supabase** trên từng thiết bị.

* **Cài đặt PWA lên iPhone & Android sau khi có link HTTPS:**
  - **iPhone (Safari):** Mở trang web → bấm **Chia sẻ (Share)** → **Thêm vào Màn hình chính (Add to Home Screen)** → **Thêm**.
  - **Android / Desktop Chrome:** Bấm biểu tượng cài ứng dụng trên thanh địa chỉ hoặc vào **Cài đặt → Dữ liệu → Cài ứng dụng**.

---

## 5. Hướng dẫn Backup & Khôi phục dữ liệu

### Sao lưu định kỳ (khuyến nghị mỗi tuần hoặc trước khi Reset)
1. Vào **Cài đặt → Dữ liệu → Tải bản sao lưu JSON**.
2. Lưu tệp `chaygo-order-backup-YYYY-MM-DD.json` vào Google Drive hoặc máy cá nhân (bao gồm toàn bộ hóa đơn, đơn mua hàng, vận đơn, khách hàng, sản phẩm, sổ thu chi, quỹ, vốn góp, chia lợi nhuận, cài đặt và STK VietQR).
3. Nếu dùng Supabase, bạn cũng có thể tải backup PostgreSQL tự động trực tiếp từ **Supabase Dashboard → Database → Backups**.

### Khôi phục dữ liệu (hoặc chuyển dữ liệu từ Cục bộ lên Supabase)
1. Vào **Cài đặt → Dữ liệu → Khôi phục từ JSON**.
2. Chọn tệp `.json` sao lưu → kiểm tra số lượng hóa đơn hiển thị trên hộp thoại xác nhận → bấm **Khôi phục ngay**.

### Reset toàn bộ dữ liệu (đồng thuận 3/3 Admin)
- Nằm ở cuối **Cài đặt → Dữ liệu → Vùng nguy hiểm**.
- Cần đủ **3/3 Admin** lần lượt đăng nhập tài khoản của chính mình và nhập đúng mật khẩu xác nhận trong vòng 24 giờ.
- Khi thực thi, hệ thống xóa hóa đơn chưa thu cọc và làm mới kho hàng, **giữ nguyên toàn bộ hóa đơn đã thu tiền cọc**, tài khoản Admin, mật khẩu, avatar và cài đặt hệ thống.
