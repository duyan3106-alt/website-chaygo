// Sao chép file này thành `env.js` và điền thông tin từ Supabase Dashboard > Project Settings > API.
// Chỉ dùng SUPABASE_ANON_KEY (khóa công khai). TUYỆT ĐỐI KHÔNG điền service_role key ở đây!
window.__CHAYGO_ENV__ = {
  SUPABASE_URL: "https://your-project-id.supabase.co",
  SUPABASE_ANON_KEY: "your-public-anon-key",
};
