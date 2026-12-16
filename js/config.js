export const APP_NAME = "CHAYGO.ORDER";
export const APP_VERSION = "2.5.0";
export const BRAND_LOGO_PATH = "./assets/images/logo.jpg";

export const TIMEZONE = "Asia/Ho_Chi_Minh";
export const TZ_OFFSET_MS = 7 * 3600 * 1000;

export const ORDER_STATUSES = [
  "Đã order",
  "Đang về VN",
  "Về kho VN",
  "Ở nhà Su",
  "Đã lên đơn",
  "Đã gửi ĐVVC",
  "Khách đã nhận hàng",
  "Khách hủy",
];

export const INITIAL_ORDER_STATUS = "Chưa đặt hàng";

export const DEFAULT_PLATFORMS = [
  "Pinduoduo",
  "Taobao",
  "1688",
  "Olive Young",
  "Khác",
];

export const PAYMENT_METHODS = {
  bank: "Chuyển khoản",
  cash: "Tiền mặt",
  cod: "COD",
};

export const DEPOSIT_PRESETS = [0, 30, 50, 100];

export const INVENTORY_MOVEMENT_TYPES = {
  in: ["Nhập kho (hàng về)", 1],
  out: ["Xuất kho (giao khách)", -1],
  ret: ["Hoàn trả", 1],
  dmg: ["Hỏng hoặc mất", -1],
  adj: ["Điều chỉnh sau kiểm kê", 0],
};

export const EXPENSE_CATEGORIES = [
  "Phí sàn",
  "Ship Trung Quốc về VN",
  "Ship nội địa",
  "Đóng gói",
  "Chi phí khác",
  "Mua hàng",
];

export const DEFAULT_CFG = {
  name: "CHAYGO.ORDER",
  footer: "CẢM ƠN QUÝ KHÁCH",
  cny: 4100,
  cnAdd: 1,
  cnFixedFee: 12000,
  usd: 26500,
  fee: 2,
  cnShip: 15000,
  mk: 30,
  ship: 25000,
  dep: 50,
  platforms: [...DEFAULT_PLATFORMS],
};

// Không hardcode thông tin tài khoản ngân hàng thật trong source code.
// Admin tự cấu hình trong Cài đặt > Ngân hàng & QR.
export const EMPTY_BANK = {
  bank: "",
  bin: "",
  acc: "",
  holder: "",
};

export const DEFAULT_ADMINS = [
  { id: 1, n: "Duy An", e: "duyan3112@gmail.com", st: "on", avatar: "", mustChangePassword: true, ll: null },
  { id: 2, n: "Thu Hà", e: "hoangtranthuhavt@gmail.com", st: "on", avatar: "", mustChangePassword: true, ll: null },
  { id: 3, n: "Thảo Vy", e: "thaobyvy3010@gmail.com", st: "on", avatar: "", mustChangePassword: true, ll: null },
];

export const ADMIN_EMAIL_WHITELIST = DEFAULT_ADMINS.map((a) => a.e.toLowerCase());

export const DEFAULT_RESERVE_TARGET = 650000;
export const DEFAULT_PROFIT_RATIO = [33.3333, 33.3333, 33.3334];

export const NAV_ITEMS = [
  { id: "tong-quan", t: "Tổng quan", i: "home" },
  { id: "ban-hang", t: "Bán hàng", i: "pos" },
  { id: "hoa-don", t: "Hóa đơn", i: "doc" },
  { id: "don-hang", t: "Quản lý đơn hàng", s: "Đơn hàng", i: "box" },
  { id: "van-don", t: "Quản lý mã vận đơn", s: "Vận đơn", i: "truck" },
  { id: "ghi-chu", t: "Ghi chú cá nhân", s: "Ghi chú", i: "note" },
  { id: "phieu-yeu-cau", t: "Phiếu yêu cầu", s: "Yêu cầu", i: "send" },
  { id: "san-pham", t: "Sản phẩm & Kho", s: "Sản phẩm", i: "tag" },
  { id: "tinh-gia", t: "Công cụ tính giá", i: "calc" },
  {
    id: "tai-chinh",
    t: "Tài chính",
    i: "coin",
    sub: ["thu-chi", "quy", "von-gop", "chia-loi-nhuan"],
  },
  { id: "khach-hang", t: "Khách hàng", i: "users", sub: ["dia-chi"] },
  { id: "cai-dat", t: "Cài đặt", i: "gear" },
];

export const BOTTOM_NAV_IDS = ["tong-quan", "san-pham", "ban-hang", "don-hang"];

export const PAGES = {
  "tong-quan": { t: "Tổng quan", ph: 2 },
  "ban-hang": {
    t: "Bán hàng",
    ph: 2,
    d: "POS ba vùng: chọn hàng, lập hóa đơn, thu tiền. Hỗ trợ cọc 0/30/50/100%, COD và chỉnh tay.",
  },
  "hoa-don": {
    t: "Hóa đơn",
    ph: 2,
    d: "Danh sách, chỉnh sửa hóa đơn đã lưu, thanh toán nhiều lần, thanh toán dư, COD và VietQR.",
  },
  "don-hang": {
    t: "Quản lý đơn hàng",
    ph: 2,
    d: "Một hóa đơn liên kết nhiều đơn mua hàng (Pinduoduo, Taobao, 1688, Olive Young...) và nhiều mã vận đơn.",
  },
  "van-don": {
    t: "Quản lý mã vận đơn",
    ph: 2,
    d: "Ghi chú nhanh mã vận đơn (MVĐ) ứng với từng sản phẩm để dễ tra cứu khi hàng về.",
  },
  "ghi-chu": {
    t: "Ghi chú cá nhân",
    ph: 2,
    d: "Không gian ghi chú riêng cho từng quản trị viên: việc cần làm, link nguồn hàng, nhắc việc.",
  },
  "phieu-yeu-cau": {
    t: "Phiếu yêu cầu",
    ph: 3,
    d: "Tạo phiếu yêu cầu Thanh toán, Góp vốn hoặc Chi phí khác giữa 3 Admin (nguồn tiền Ngân hàng).",
  },
  "san-pham": {
    t: "Sản phẩm & Kho",
    ph: 2,
    d: "Danh mục sản phẩm, lưu trữ không xóa cứng và quản lý biến động tồn kho.",
  },
  "tinh-gia": {
    t: "Công cụ tính giá",
    ph: 2,
    d: "Giá bán = [(Giá SP + 1 CNY) × 4,100 + 12,000] × (1 + lợi nhuận), làm tròn đến hàng nghìn gần nhất.",
  },
  "tai-chinh": {
    t: "Tài chính",
    ph: 3,
    d: "Tách biệt doanh thu, tiền thực thu, tiền cọc, công nợ, COD chờ đối soát và lợi nhuận.",
  },
  "thu-chi": {
    t: "Thu chi",
    g: "Tài chính",
    ph: 3,
    d: "Sổ cái hợp nhất dòng tiền thực. Giao dịch thủ công đảo bút toán, không xóa.",
  },
  quy: {
    t: "Quỹ kinh doanh",
    g: "Tài chính",
    ph: 3,
    d: "Số dư = số dư đầu kỳ + tiền vào đã xác nhận − tiền ra đã xác nhận.",
  },
  "von-gop": {
    t: "Vốn góp",
    g: "Tài chính",
    ph: 3,
    d: "Theo dõi góp vốn và rút vốn của 3 admin; không tính vào doanh thu hay lợi nhuận.",
  },
  "chia-loi-nhuan": {
    t: "Chia lợi nhuận",
    g: "Tài chính",
    ph: 3,
    d: "Giữ tối thiểu mức dự phòng (mặc định 650,000 VND) trong quỹ trước khi chia cho 3 admin.",
  },
  "khach-hang": {
    t: "Khách hàng",
    ph: 2,
    d: "Hồ sơ khách, nhiều địa chỉ giao hàng, sao chép nhanh địa chỉ và lịch sử hóa đơn.",
  },
  "dia-chi": {
    t: "Phân tích địa chỉ",
    g: "Khách hàng",
    ph: 2,
    d: "Dán thông tin thô, tách thành 3 dòng chuẩn: Họ tên, SĐT, Địa chỉ.",
  },
  "cai-dat": {
    t: "Cài đặt",
    ph: 3,
    d: "Cấu hình tài khoản ngân hàng VietQR, tỷ giá, sàn mua hàng, admin, nhật ký và sao lưu dữ liệu.",
  },
  design: {
    t: "Hệ thống thiết kế",
    g: "Nền tảng",
    ph: 1,
    d: "Token màu, kiểu chữ, thành phần dùng chung và kiểm thử logic nghiệp vụ.",
  },
};

const SUPABASE_CFG_KEY = "cg_sb_cfg";

export function getRuntimeEnv() {
  const env = (typeof window !== "undefined" && window.__CHAYGO_ENV__) || {};
  let stored = {};
  try {
    stored = JSON.parse(localStorage.getItem(SUPABASE_CFG_KEY) || "{}");
  } catch (_) {}

  const supabaseUrl = String(env.SUPABASE_URL || stored.url || "").trim().replace(/\/$/, "");
  const supabaseAnonKey = String(env.SUPABASE_ANON_KEY || stored.anonKey || "").trim();
  const isPlaceholder =
    !supabaseUrl ||
    !supabaseAnonKey ||
    supabaseUrl.includes("your-project-id") ||
    supabaseAnonKey.includes("your-public-anon-key");

  return {
    supabaseUrl: isPlaceholder ? "" : supabaseUrl,
    supabaseAnonKey: isPlaceholder ? "" : supabaseAnonKey,
    hasSupabase: !isPlaceholder,
    source: env.SUPABASE_URL && !String(env.SUPABASE_URL).includes("your-project-id") ? "env.js" : stored.url ? "settings" : "none",
  };
}

export function saveSupabaseRuntimeConfig(url, anonKey) {
  const cleanUrl = String(url || "").trim().replace(/\/$/, "");
  const cleanKey = String(anonKey || "").trim();
  if (!cleanUrl || !cleanKey) {
    localStorage.removeItem(SUPABASE_CFG_KEY);
    return;
  }
  localStorage.setItem(SUPABASE_CFG_KEY, JSON.stringify({ url: cleanUrl, anonKey: cleanKey }));
}
