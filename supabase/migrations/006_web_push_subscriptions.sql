-- ============================================================================
-- CHAYGO.ORDER — Migration 006
-- Hỗ trợ Thông báo đẩy nền ngoài ứng dụng (Web Push / VAPID Banner Notifications)
-- 1. Lưu khóa công khai VAPID dùng chung 3 Admin trong `public.app_settings`
-- 2. Bảng `public.push_subscriptions` lưu thiết bị đăng ký nhận push của 3 Admin
-- 3. Các RPC quản lý khóa VAPID & subscription thiết bị (khóa chặt 3 Admin)
-- ============================================================================

alter table public.app_settings
  add column if not exists vapid_public_key text not null default '';

create table if not exists public.push_subscriptions (
  endpoint text primary key,
  admin_id smallint not null references public.admin_users(id) on delete cascade,
  admin_email text not null default '',
  p256dh text not null,
  auth text not null,
  user_agent text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_push_subscriptions_admin_id
  on public.push_subscriptions (admin_id);

alter table public.push_subscriptions enable row level security;
alter table public.push_subscriptions force row level security;

drop policy if exists admin_full_access on public.push_subscriptions;
create policy admin_full_access on public.push_subscriptions
  for all to authenticated
  using (public.is_active_admin())
  with check (public.is_active_admin());

-- Lấy cấu hình Web Push & thống kê thiết bị đang đăng ký
create or replace function public.get_web_push_config()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_adm_id smallint;
  v_vapid text := '';
  v_my_devices integer := 0;
  v_total_devices integer := 0;
  v_by_admin jsonb := '[]'::jsonb;
begin
  if not public.is_active_admin() then
    raise exception 'Truy cập bị từ chối: chỉ 3 admin được cấp quyền.';
  end if;

  select id into v_adm_id from public.admin_users where lower(email) = v_email limit 1;
  select coalesce(vapid_public_key, '') into v_vapid from public.app_settings where id = 1;
  select count(*) into v_my_devices from public.push_subscriptions where admin_id = v_adm_id;
  select count(*) into v_total_devices from public.push_subscriptions;

  select coalesce(jsonb_agg(jsonb_build_object(
    'adminId', a.id,
    'name', a.display_name,
    'devices', (select count(*) from public.push_subscriptions ps where ps.admin_id = a.id)
  ) order by a.id), '[]'::jsonb)
  into v_by_admin
  from public.admin_users a;

  return jsonb_build_object(
    'vapidPublicKey', v_vapid,
    'myDevices', v_my_devices,
    'totalDevices', v_total_devices,
    'subscribedAdmins', v_by_admin
  );
end;
$$;

-- Lưu khóa công khai VAPID (dùng chung cho cả 3 Admin)
create or replace function public.set_vapid_public_key(p_key text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_clean text := trim(coalesce(p_key, ''));
begin
  if not public.is_active_admin() then
    raise exception 'Truy cập bị từ chối: chỉ 3 admin được cấp quyền.';
  end if;

  if v_clean <> '' and v_clean !~ '^[A-Za-z0-9_-]{60,140}$' then
    raise exception 'Khóa VAPID Public Key không đúng định dạng Base64URL.';
  end if;

  update public.app_settings
  set vapid_public_key = v_clean,
      updated_at = now(),
      updated_by = v_email
  where id = 1;

  return jsonb_build_object('ok', true, 'vapidPublicKey', v_clean);
end;
$$;

-- Lưu / cập nhật PushSubscription của thiết bị hiện tại gắn với Admin đang đăng nhập
create or replace function public.upsert_push_subscription(
  p_endpoint text,
  p_p256dh text,
  p_auth text,
  p_user_agent text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_adm public.admin_users%rowtype;
begin
  if not public.is_active_admin() then
    raise exception 'Truy cập bị từ chối: chỉ 3 admin được cấp quyền.';
  end if;

  select * into v_adm from public.admin_users where lower(email) = v_email and is_active = true limit 1;
  if not found then
    raise exception 'Không tìm thấy tài khoản quản trị hoạt động.';
  end if;

  if trim(coalesce(p_endpoint, '')) = '' or trim(coalesce(p_p256dh, '')) = '' or trim(coalesce(p_auth, '')) = '' then
    raise exception 'Thiếu thông tin PushSubscription hợp lệ.';
  end if;

  insert into public.push_subscriptions (endpoint, admin_id, admin_email, p256dh, auth, user_agent, created_at, updated_at)
  values (trim(p_endpoint), v_adm.id, v_adm.email, trim(p_p256dh), trim(p_auth), left(coalesce(p_user_agent, ''), 240), now(), now())
  on conflict (endpoint) do update
    set admin_id = excluded.admin_id,
        admin_email = excluded.admin_email,
        p256dh = excluded.p256dh,
        auth = excluded.auth,
        user_agent = excluded.user_agent,
        updated_at = now();

  return jsonb_build_object('ok', true, 'adminId', v_adm.id);
end;
$$;

-- Gỡ PushSubscription khi đăng xuất hoặc tắt thông báo trên thiết bị
create or replace function public.delete_push_subscription(p_endpoint text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_active_admin() then
    raise exception 'Truy cập bị từ chối: chỉ 3 admin được cấp quyền.';
  end if;

  delete from public.push_subscriptions where endpoint = trim(coalesce(p_endpoint, ''));
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.get_web_push_config() from public;
grant execute on function public.get_web_push_config() to authenticated;

revoke all on function public.set_vapid_public_key(text) from public;
grant execute on function public.set_vapid_public_key(text) to authenticated;

revoke all on function public.upsert_push_subscription(text, text, text, text) from public;
grant execute on function public.upsert_push_subscription(text, text, text, text) to authenticated;

revoke all on function public.delete_push_subscription(text) from public;
grant execute on function public.delete_push_subscription(text) to authenticated;
