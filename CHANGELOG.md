# CHANGELOG – CHAYGO.ORDER

## [2.3.0] - 2026-12-02 (PHASE 6 – TESTING & FINAL AUDIT)
### Sửa lỗi & hoàn thiện cuối cùng
- **Sửa lỗi hiển thị Avatar Admin mặc định (`js/ui/avatar.js`, `css/style.css`, `js/modules/settings.js`):** Render trực tiếp SVG avatar tối giản cho trạng thái mặc định (đồng thời giữ tệp `./assets/icons/default-avatar.svg` dự phòng), hiển thị sắc nét ngay lập tức ở Bước 1–2–3 Đăng nhập, Sidebar, Mobile Drawer, Quản trị viên và Xem trước khi tùy chỉnh/khôi phục mặc định.
- **Dọn sạch codebase:** Loại bỏ hoàn toàn file cầu nối cũ `js/modules/phase1-bridge.js` và trường thừa `codNote` trong `js/state.js`.
- **Mở rộng bộ kiểm thử (`tests/business-logic.test.js`):** Nâng lên **26 bài kiểm thử** bao phủ đủ 14 nhóm nghiệp vụ trọng yếu (bao gồm lưu & tải lại dữ liệu giữ nguyên tồn âm/avatar/hóa đơn, avatar độc lập không dùng số thứ tự, và escape HTML chống XSS).
- **Hoàn thiện tài liệu bàn giao (`README.md`, `PROJECT_STATUS.md`, `CHANGELOG.md`):** Bổ sung đầy đủ hướng dẫn deploy Production (Cloudflare Pages / Netlify / Vercel), hướng dẫn backup & khôi phục dữ liệu, quy trình 3 SQL migrations và cài PWA trên iPhone.

### Kết quả kiểm thử & Final Audit
- **Kiểm tra tĩnh & cú pháp 39 file JS/MJS:** `0` lỗi cú pháp, `0` lỗi `import`/`export`, `0` nút `data-act` thiếu handler.
- **Kiểm tra bảo mật:** `0` mật khẩu plain text (`admin2026` / `Admin2026`), `0` `service_role` key trong frontend, `0` lỗi XSS chưa escape trên template HTML, RLS bắt buộc trên toàn bộ 15 bảng Supabase, ẩn hoàn toàn System Design.
- **Kiểm tra tài nguyên PWA & Logo:** `100%` tệp trong `manifest.json` và `service-worker.js` tồn tại đầy đủ trên đĩa (bao gồm logo chính thức `./assets/images/logo.jpg` và 5 icon).

## [2.2.1] - 2026-12-02
### Sửa lỗi khẩn cấp (Hotfix SyntaxError & Service Worker Cache cũ)
- **`js/core/reset-service.js`:** Sửa lỗi ký tự xuống dòng chưa escape trong `RESET_WARNING_TEXT` gây `SyntaxError` khi nạp module ES.
- **`service-worker.js`, `js/app.js`, `index.html`:** Chuyển chiến lược cache sang **Network-First**, tự động hủy đăng ký Service Worker & xóa cache cũ khi chạy trên `localhost` / `127.0.0.1` và thêm `?v=2.2.1` để trình duyệt không bị kẹt ở bản giao diện cũ.
- **`js/auth.js`:** Bổ sung hàm SHA-256 chuẩn FIPS 180-4 fallback cho môi trường LAN HTTP (khi không có `crypto.subtle`), đảm bảo xác thực chặt mật khẩu mặc định `admin2026` ở mọi môi trường.

## [2.2.0] - 2026-12-02
### Đã tạo mới & chỉnh sửa (Admin Login 3-Step, 3/3 Reset Data Consensus, Hide System Design & Custom Avatars)
- Tạo mới: `assets/icons/default-avatar.svg`, `js/ui/avatar.js`, `js/core/reset-service.js`, `supabase/migrations/003_admin_avatars_and_reset_workflow.sql`
- Cập nhật: `css/style.css`, `js/config.js`, `js/state.js`, `js/core/password-policy.js`, `js/auth.js`, `js/db/local-adapter.js`, `js/db/supabase-adapter.js`, `js/db/database.js`, `js/navigation.js`, `js/app.js`, `js/modules/dashboard.js`, `js/modules/settings.js`, `service-worker.js`, `tests/business-logic.test.js`, `.env.example`, `.gitignore`, `README.md`, `PROJECT_STATUS.md`, `CHANGELOG.md`

### Nội dung thay đổi chính
1. **Giao diện đăng nhập 3 bước:**
   - Bước 1: Chỉ hiển thị 3 thẻ Admin (Avatar, Tên Admin, Email), không hiển thị ô mật khẩu hay chức năng khác.
   - Bước 2: Click vào Admin chuyển sang màn hình nhập mật khẩu riêng (mật khẩu khởi tạo mặc định `admin2026`, không lưu plain text trong source hay localStorage).
   - Bước 3: Bắt buộc đổi mật khẩu lần đầu với danh sách 5 điều kiện cập nhật tick xanh trực tiếp (≥ 8 ký tự, chữ hoa, chữ thường, chữ số, ký tự đặc biệt) + ô xác nhận mật khẩu; nút Lưu chỉ mở khi tất cả hợp lệ và trùng khớp; đổi xong chuyển thẳng tới Dashboard.
2. **Reset toàn bộ dữ liệu (đồng thuận 3/3 Admin):**
   - Đặt trong vùng nguy hiểm riêng ở `Cài đặt → Dữ liệu` (không dễ bấm nhầm).
   - Luồng 4 bước: Cảnh báo nguyên văn → Xác thực mật khẩu Admin khởi tạo → Chờ 2 Admin còn lại đăng nhập tự xác nhận bằng mật khẩu hoặc từ chối (có hạn 24h, cho hủy trước khi đủ 3/3, chặn tạo trùng, chặn tự xác nhận thay) → Thực thi Reset nguyên tử trong transaction (xóa hóa đơn chưa thu cọc & dữ liệu kho hàng; giữ nguyên hóa đơn đã thu cọc, tài khoản Admin, mật khẩu, avatar & cài đặt hệ thống).
   - Hỗ trợ đồng bộ & thực thi trực tiếp trên PostgreSQL backend (`003_admin_avatars_and_reset_workflow.sql`).
3. **Ẩn hoàn toàn System Design:** Xóa khỏi Sidebar desktop, Mobile Menu, tìm kiếm trang và chặn truy cập `#design` đối với Admin thông thường (vẫn giữ file trong source cho lập trình viên qua cờ debug).
4. **Avatar Admin mặc định & tùy chỉnh:** Bỏ hoàn toàn avatar số thứ tự `1, 2, 3`; dùng mẫu avatar mặc định tối giản `./assets/icons/default-avatar.svg`; mỗi Admin tự tải ảnh từ thiết bị, xem trước trực tiếp, lưu hoặc khôi phục mặc định mà không ảnh hưởng 2 Admin còn lại; hiển thị đồng nhất trên toàn hệ thống.

### Kết quả kiểm thử
- Kiểm tra tĩnh 100% import/export trên toàn bộ 38 file JS ES Modules (0 lỗi), 0 nút `data-act` thiếu handler, 0 mật khẩu plain text (`admin2026` / `Admin2026`) trong frontend, 100% tài nguyên PWA precache hợp lệ.
- Mở rộng bộ kiểm thử `tests/business-logic.test.js` lên 23 bài (bổ sung 5 điều kiện mật khẩu, Reset 3/3 Admin đồng thuận, từ chối/hủy Reset, bảo toàn HĐ có cọc & avatar độc lập).

## [2.1.0-phase5] - 2026-12-02
### Đã tạo mới & chỉnh sửa (System Fix, Business Logic Update, Brand Logo & Phase 5 PWA)
- Tạo mới: `assets/images/logo.jpg`, `assets/icons/icon-192.png`, `assets/icons/icon-512.png`, `assets/icons/apple-touch-icon.png`, `assets/icons/favicon-32.png`, `manifest.json`, `service-worker.js`, `js/core/inventory.js`, `supabase/migrations/002_update_inventory_pricing_soft_delete.sql`
- Chỉnh sửa: `index.html`, `css/tokens.css`, `css/style.css`, `css/components.css`, `css/responsive.css`, `js/config.js`, `js/utils.js`, `js/state.js`, `js/core/calculations.js`, `js/core/receipt.js`, `js/db/local-adapter.js`, `js/navigation.js`, `js/app.js`, `js/modules/dashboard.js`, `js/modules/customers.js`, `js/modules/products.js`, `js/modules/pricing.js`, `js/modules/pos.js`, `js/modules/invoices.js`, `js/modules/orders.js`, `js/modules/settings.js`, `js/modules/design-system.js`, `tests/business-logic.test.js`, `README.md`, `PROJECT_STATUS.md`, `CHANGELOG.md`

### Nội dung thay đổi chính
1. **Sửa lỗi Scroll toàn hệ thống:** Thêm `grid-template-rows: minmax(0, 1fr); min-height: 0;` cho `.app`, `min-height: 0; overflow-y: auto;` cho `.sb` và `.ct`, `min-height: 0; overflow: hidden;` cho `.mn`, `margin: auto` trên `.lgf` (tránh cắt đầu form đăng nhập), header `.mh` sticky trong modal `.md` và chuyển `env(safe-area-inset-*)` khỏi `:root`.
2. **Xóa khách hàng & sản phẩm:** Thêm nút xóa kèm hộp thoại xác nhận; tự động xóa mềm (`deleted: true`) nếu đã phát sinh hóa đơn/biến động kho để giữ nguyên lịch sử và ẩn khỏi danh sách hoạt động / POS; xóa cứng nếu chưa phát sinh giao dịch.
3. **Công thức tính giá mới:** Cập nhật tập trung tại `js/core/calculations.js` & `js/config.js`: `[(Giá SP + 1 CNY) × 4,100 + 12,000] × (1 + 30%/40%)`, làm tròn hàng nghìn gần nhất (`288,686 → 289,000`, `288,400 → 288,000`, `288,500 → 289,000`), tự động cập nhật ngay khi gõ.
4. **Tồn kho âm & tự động đồng bộ:** Gỡ bỏ chặn số âm (cho phép nhập số âm thủ công & bán vượt tồn như `10 - 12 = -2`), bổ sung `js/core/inventory.js` bất biến lặp (nháp không trừ, xác nhận bán trừ 1 lần duy nhất, reload không trừ lặp, sửa SL cập nhật đúng chênh lệch, hủy/xóa hóa đơn tự động hoàn kho, lưu đầy đủ lịch sử `mv`).
5. **COD – Xem thông tin giao hàng:** Xóa bỏ toàn bộ ô nhập ghi chú COD cũ; thay bằng nút `COD – Xem thông tin giao hàng` mở bảng xem thông tin giao hàng & hướng dẫn đối soát COD (không làm thay đổi tổng tiền hoặc trạng thái thanh toán).
6. **Logo chính thức:** Tích hợp đúng file logo vào `assets/images/logo.jpg` (đường dẫn tương đối, không Base64), hiển thị tại Đăng nhập, Đổi mật khẩu, Sidebar desktop, Header mobile, Drawer mobile và tạo bộ icon PWA/iOS từ logo gốc.
7. **Phase 5 – PWA & Mobile Optimization:** Bổ sung `manifest.json`, `service-worker.js`, `apple-touch-icon`, ngăn tự động zoom input trên iOS (`font-size: 16px`), tối ưu lưới KPI & bảng trên màn hình nhỏ.

### Kết quả kiểm thử
- Kiểm tra tĩnh 100% import/export trên 35 file JS ES Modules (0 lỗi), 0 nút `data-act` thiếu handler, 0 mật khẩu hardcode/Base64 logo.
- Đối chiếu toán học 100% công thức tính giá, làm tròn hàng nghìn và chuỗi kịch bản tồn kho âm/idempotent/hủy/sửa.
- Bộ test `tests/business-logic.test.js` mở rộng lên 21 bài kiểm thử.

## [2.0.0-phase4] - 2026-12-02
### Đã tạo mới & cập nhật (Phase 4 – Supabase & Security)
- Tạo mới: `supabase/migrations/001_initial_schema.sql`, `supabase/provision-admins.mjs`, `js/db/supabase-adapter.js`, `js/core/password-policy.js`, `env.example.js`, `.gitignore`
- Cập nhật: `index.html`, `js/config.js`, `js/db/local-adapter.js`, `js/db/database.js`, `js/auth.js`, `js/state.js`, `js/navigation.js`, `js/modules/settings.js`, `js/app.js`, `tests/business-logic.test.js`, `.env.example`, `README.md`, `PROJECT_STATUS.md`, `CHANGELOG.md`

### Nội dung thay đổi chính
- **Danh sách 3 admin chính thức:** Cập nhật Duy An (`duyan3112@gmail.com`), Thu Hà (`hoangtranthuhavt@gmail.com`), Thảo Vy (`thaobyvy3010@gmail.com`) kèm cơ chế di trú an toàn dữ liệu cục bộ cũ.
- **Schema & RLS Supabase (`001_initial_schema.sql`):** Thiết kế 14 bảng chuẩn hóa, bật `ENABLE` + `FORCE ROW LEVEL SECURITY` chỉ cho đúng 3 email admin hoạt động, bảo vệ bảng bất biến (`profit_distributions`, `audit_logs`), thêm RPC nguyên tử `load_workspace_snapshot` / `save_workspace_snapshot` chống ghi đè theo `version` và bật Supabase Realtime trên `sync_meta`.
- **Script khởi tạo admin (`supabase/provision-admins.mjs`):** Tạo 3 tài khoản Supabase Auth với mật khẩu mặc định lấy từ biến môi trường `.env` (`INITIAL_ADMIN_PASSWORD=Admin2026`) và gắn cờ `must_change_password: true` — không hardcode mật khẩu trong frontend.
- **Đổi mật khẩu bắt buộc lần đầu:** Chặn mọi route chính và hiển thị màn hình đổi mật khẩu tối giản ngay sau khi đăng nhập lần đầu; thêm chức năng tự đổi mật khẩu trong `Cài đặt > Quản trị viên`.
- **Supabase Adapter & xử lý mất mạng:** Đồng bộ realtime giữa 3 admin, hiển thị trạng thái đồng bộ trên topbar (`Đã đồng bộ` / `Đang đồng bộ...` / `Lỗi đồng bộ · Thử lại` / `Ngoại tuyến`), cache đọc ngoại tuyến và tự tải lại khi phát hiện xung đột phiên bản.

### Kết quả kiểm thử
- Kiểm tra tĩnh 100% đường dẫn `import`/`export`, `data-act`, không chứa mật khẩu hardcode (`Admin2026`, `"demo"`) hay `service_role` key trong toàn bộ mã nguồn frontend (`js/`, `index.html`).
- Mở rộng `tests/business-logic.test.js` lên 19 bài kiểm thử (bổ sung kiểm tra whitelist 3 admin & quy tắc mật khẩu mạnh).

## [2.0.0-phase3] - 2026-12-02
### Đã tạo mới, chỉnh sửa & dọn dẹp (Phase 3 – Finance, Settings & Login UI)
- Tạo mới: `js/modules/finance.js`, `js/modules/transactions.js`, `js/modules/cash-funds.js`, `js/modules/capital.js`, `js/modules/profit-distribution.js`, `js/modules/settings.js`
- Xóa file tạm: `js/modules/phase1-bridge.js`
- Cập nhật: `css/style.css`, `css/components.css`, `css/responsive.css`, `js/navigation.js`, `js/state.js`, `js/app.js`, `tests/business-logic.test.js`, `PROJECT_STATUS.md`, `CHANGELOG.md`

### Nội dung thay đổi chính
- **Màn hình đăng nhập:** Xóa hoàn toàn phần hóa đơn minh họa (`aside.lgr` / `.rc`) bên phải; chuyển sang 1 khung đăng nhập tối giản căn giữa nhất quán với token thiết kế CHAYGO.ORDER, không thay đổi logic đăng nhập.
- **Tài chính tổng quan (`finance.js`):** 8 KPI tách bạch doanh thu/thực thu/chi phí/lợi nhuận/công nợ/COD/quỹ/vốn, khối phân biệt khoản tiền (có thanh toán dư), biểu đồ 7 ngày & 6 tháng, danh sách đối soát & kiểm tra toàn vẹn.
- **Sổ thu chi (`transactions.js`):** Sổ cái hợp nhất có lọc theo kỳ/quỹ/thu-chi, ghi thu/chi thủ công, chuyển quỹ nội bộ, đảo bút toán bắt buộc lý do (cho chọn ngày đảo hợp lệ với kỳ đang mở, không xóa cứng).
- **Quỹ kinh doanh (`cash-funds.js`):** Theo dõi số dư từng quỹ, cập nhật số dư đầu kỳ, hỗ trợ thêm mới và đổi tên quỹ.
- **Vốn góp (`capital.js`):** Theo dõi góp vốn / rút vốn từng admin (ràng buộc đủ vốn cá nhân & đủ quỹ, bắt buộc lý do rút vốn), tách biệt hoàn toàn khỏi doanh thu/lợi nhuận.
- **Chia lợi nhuận (`profit-distribution.js`):** Giữ tối thiểu 650,000 VND trong quỹ, cho chọn quỹ chi, chỉnh tỷ lệ chia 3 admin, xác nhận đơn ước tính và chốt khóa kỳ.
- **Cài đặt (`settings.js`):** Đủ 8 tab gồm quản lý danh sách sàn mua hàng (thêm/xóa sàn), cấu hình/xóa STK VietQR, tỷ giá, hóa đơn, tài chính, 3 admin, nhật ký hoạt động (lọc & tìm kiếm giữ focus IME-safe) và xuất + **khôi phục bản sao lưu JSON**.

### Kết quả kiểm thử
- Kiểm tra tĩnh 100% đường dẫn `import`/`export` và hành động `data-act` trên toàn bộ 31 file JS ES Modules (0 lỗi).
- Mở rộng `tests/business-logic.test.js` lên 17 bài kiểm thử (bổ sung đảo bút toán, chuyển quỹ/vốn góp, giữ mốc dự phòng 650k & khóa kỳ).

## [2.0.0-phase2] - 2026-12-02
### Đã tạo mới & chỉnh sửa (Phase 2 – Core Modules)
- Tạo mới: `js/ui/charts.js`, `js/modules/dashboard.js`, `js/modules/pos.js`, `js/modules/invoices.js`, `js/modules/orders.js`, `js/modules/products.js`, `js/modules/customers.js`, `js/modules/pricing.js`
- Cập nhật: `js/state.js`, `js/app.js`, `tests/business-logic.test.js`, `PROJECT_STATUS.md`, `CHANGELOG.md`

### Nội dung thay đổi chính
- **Dashboard:** Khôi phục đầy đủ 6 KPI, so sánh tháng trước, khối phân biệt khoản tiền, 2 biểu đồ SVG, trạng thái đơn, 5 hóa đơn gần đây, việc cần xử lý, cảnh báo tồn kho và cảnh báo chưa nhập STK VietQR.
- **POS:** Bổ sung đầy đủ mức cọc `0%`, `30%`, `50%`, `100%`, `COD`, chỉnh tay số tiền cọc, ghi chú COD và tự động lưu tạm giỏ hàng (`sessionStorage`).
- **Hóa đơn:** Cho phép **sửa hóa đơn đã lưu trong mọi trường hợp** (khách, sản phẩm, giá, phí ship, giảm giá, ghi chú/COD) kèm ghi nhật ký `log` + `audit`; hỗ trợ **thanh toán dư** + nút hoàn đúng tiền thừa; lọc theo trạng thái & khoảng ngày; tạo VietQR từ STK người dùng nhập; tải PNG biên lai chuẩn trình duyệt.
- **Đơn hàng đa sàn:** Hỗ trợ Pinduoduo, Taobao, 1688, Olive Young và sàn tùy chỉnh; có ô chọn **"Từ sàn nào"** ở cả form đơn mua hàng lẫn form thêm mã vận đơn (hỗ trợ nhập vận đơn trực tiếp từ hóa đơn hoặc tab Vận đơn); cho phép chọn quỹ chi (`Ngân hàng` / `Tiền mặt`).
- **Sản phẩm & Kho:** Đầy đủ thêm/sửa/lưu trữ/lọc tồn và 5 loại biến động kho.
- **Khách hàng & Địa chỉ:** Bổ sung chi tiết khách hàng, nhiều địa chỉ giao hàng, sao chép nhanh địa chỉ 1 chạm, lịch sử hóa đơn, và nối công cụ tách địa chỉ vào danh bạ.
- **UX gõ tiếng Việt:** Thêm xử lý `compositionstart`/`compositionend` khi tìm kiếm trực tiếp để không vỡ dấu tiếng Việt.

### Kết quả kiểm thử
- Đã kiểm tra tĩnh 100% đường dẫn `import`/`export` trên 26 file JS ES Modules (0 lỗi), 0 lỗi escape regex.
- Mở rộng `tests/business-logic.test.js` lên 14 bài kiểm thử (bổ sung đa sàn/vận đơn, sửa hóa đơn sinh thanh toán dư & hoàn tiền dư, cọc 0/30/50/100%/COD).

## [2.0.0-phase1] - 2026-12-01
### Đã tạo mới (Phase 1 – Foundation)
- `index.html`, `css/tokens.css`, `css/style.css`, `css/components.css`, `css/responsive.css`
- `js/config.js`, `js/utils.js`, `js/state.js`, `js/auth.js`, `js/navigation.js`, `js/app.js`
- `js/core/calculations.js`, `js/core/vietqr.js`, `js/core/receipt.js`, `js/core/address-parser.js`, `js/core/ledger.js`
- `js/db/local-adapter.js`, `js/db/database.js`
- `js/ui/icons.js`, `js/ui/overlay.js`
- `js/modules/design-system.js`, `js/modules/phase1-bridge.js`
- `tests/business-logic.test.js`, `tests/test-runner.html`, `.env.example`, `README.md`, `PROJECT_STATUS.md`, `CHANGELOG.md`

### Thay đổi & sửa lỗi chính
- Tách toàn bộ monolith HTML 131 KB sang kiến trúc ES Modules nhiều file.
- Loại bỏ hoàn toàn phụ thuộc `window.claude.use("downloads")`; thay bằng tải Blob chuẩn trình duyệt cho biên lai PNG và sao lưu JSON.
- Xóa thông tin tài khoản ngân hàng hardcode khỏi mã nguồn; chuyển sang nhập tay trong Cài đặt.
- Hỗ trợ tính toán thanh toán dư (`overpaid`) và trường `platform` (Pinduoduo, Taobao, 1688, Olive Young...) trong schema chuẩn hóa dữ liệu.
- Memoize sổ cái `getLedger()`, sửa ngày ghi sổ đơn mua hàng theo `t.date`, khắc phục trùng ID bằng `genId()`.
- Thay modal thông báo tĩnh bằng thông báo tính từ dữ liệu thật.
- Tối ưu chiều cao `100dvh` cho iOS Safari.

### Kết quả kiểm thử
- Đã kiểm tra tĩnh 100% đường dẫn import/export giữa các ES Modules, cú pháp regex/escape và đối chiếu toàn bộ công thức tiền tệ/VietQR/sổ cái.
- Mở `tests/test-runner.html` trên trình duyệt (hoặc chạy `node tests/business-logic.test.js` ở máy local) để chạy trực tiếp 11 bài kiểm thử tự động.
