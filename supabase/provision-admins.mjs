/**
 * Script khởi tạo 3 tài khoản quản trị CHAYGO.ORDER trên Supabase Auth.
 * CHỈ CHẠY 1 LẦN TRÊN MÁY QUẢN TRỊ (Node.js >= 18), KHÔNG ĐƯA VÀO FRONTEND!
 *
 * Cách chạy:
 *   1. Sao chép `.env.example` thành `.env` và điền:
 *      SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, INITIAL_ADMIN_PASSWORD
 *   2. Chạy:
 *      node --env-file=.env supabase/provision-admins.mjs
 */

const SUPABASE_URL = process.env.SUPABASE_URL;
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const INITIAL_PASSWORD = process.env.INITIAL_ADMIN_PASSWORD;

if (!SUPABASE_URL || !SERVICE_ROLE_KEY || !INITIAL_PASSWORD) {
  console.error("Thiếu biến môi trường: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY hoặc INITIAL_ADMIN_PASSWORD.");
  process.exit(1);
}

const ADMINS = [
  { id: 1, name: "Duy An", email: "duyan3112@gmail.com" },
  { id: 2, name: "Thu Hà", email: "hoangtranthuhavt@gmail.com" },
  { id: 3, name: "Thảo Vy", email: "thaobyvy3010@gmail.com" },
];

async function createAdminUser(admin) {
  const res = await fetch(`${SUPABASE_URL.replace(/\/$/, "")}/auth/v1/admin/users`, {
    method: "POST",
    headers: {
      apikey: SERVICE_ROLE_KEY,
      Authorization: `Bearer ${SERVICE_ROLE_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      email: admin.email,
      password: INITIAL_PASSWORD,
      email_confirm: true,
      user_metadata: {
        admin_id: admin.id,
        display_name: admin.name,
        must_change_password: true,
      },
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (res.ok) {
    console.log(`[OK] Đã tạo tài khoản ${admin.name} (${admin.email}) — yêu cầu đổi mật khẩu lần đầu.`);
  } else if (res.status === 422 || /already been registered|already exists/i.test(JSON.stringify(data))) {
    console.log(`[SKIP] Tài khoản ${admin.email} đã tồn tại trên Supabase Auth.`);
  } else {
    console.error(`[ERR] Lỗi tạo ${admin.email}:`, res.status, data);
  }
}

for (const admin of ADMINS) {
  await createAdminUser(admin);
}
console.log("Hoàn tất khởi tạo 3 quản trị viên. Hãy tắt Public Signups trong Supabase Dashboard > Authentication > Providers > Email.");
