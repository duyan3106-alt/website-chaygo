-- ============================================================================
-- CHAYGO.ORDER — Supabase Initial Schema, Auth Whitelist & Row Level Security
-- Migration: 001_initial_schema.sql
-- ============================================================================
-- Nguyên tắc bảo mật:
-- 1. Chỉ đúng 3 email admin hoạt động trong `public.admin_users` được phép đọc/ghi.
-- 2. Mọi bảng đều bật ENABLE + FORCE ROW LEVEL SECURITY.
-- 3. Không có tài khoản khách hàng.
-- 4. Lưu dữ liệu đồng bộ qua RPC nguyên tử có kiểm soát phiên bản (optimistic lock).
-- ============================================================================

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. Bảng whitelist 3 quản trị viên
-- ----------------------------------------------------------------------------
create table if not exists public.admin_users (
  id smallint primary key check (id in (1, 2, 3)),
  auth_user_id uuid unique references auth.users(id) on delete set null,
  email text unique not null check (email = lower(trim(email))),
  display_name text not null,
  is_active boolean not null default true,
  must_change_password boolean not null default true,
  last_login_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into public.admin_users (id, email, display_name, is_active, must_change_password)
values
  (1, 'duyan3112@gmail.com', 'Duy An', true, true),
  (2, 'hoangtranthuhavt@gmail.com', 'Thu Hà', true, true),
  (3, 'thaobyvy3010@gmail.com', 'Thảo Vy', true, true)
on conflict (id) do update
  set email = excluded.email,
      display_name = excluded.display_name;

-- Hàm kiểm tra quyền admin dùng chung cho tất cả chính sách RLS
create or replace function public.is_active_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.admin_users a
    where a.is_active = true
      and lower(a.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;

-- ----------------------------------------------------------------------------
-- 2. Bảng đồng bộ phiên bản (dùng cho Realtime & Optimistic Locking)
-- ----------------------------------------------------------------------------
create table if not exists public.sync_meta (
  id smallint primary key default 1 check (id = 1),
  version bigint not null default 1,
  updated_at timestamptz not null default now(),
  updated_by_email text
);

insert into public.sync_meta (id, version)
values (1, 1)
on conflict (id) do nothing;

-- ----------------------------------------------------------------------------
-- 3. Cài đặt hệ thống & Cấu hình ngân hàng VietQR
-- ----------------------------------------------------------------------------
create table if not exists public.app_settings (
  id smallint primary key default 1 check (id = 1),
  shop_name text not null default 'CHAYGO.ORDER',
  receipt_footer text not null default 'CẢM ƠN QUÝ KHÁCH',
  cny_rate integer not null default 4200 check (cny_rate > 0),
  usd_rate integer not null default 26500 check (usd_rate > 0),
  fee_percent numeric(6,2) not null default 2 check (fee_percent >= 0 and fee_percent <= 100),
  cn_ship_vnd integer not null default 15000 check (cn_ship_vnd >= 0),
  default_markup numeric(6,2) not null default 30 check (default_markup >= 0),
  default_ship_vnd integer not null default 25000 check (default_ship_vnd >= 0),
  default_deposit_pct numeric(6,2) not null default 50 check (default_deposit_pct >= 0 and default_deposit_pct <= 100),
  platforms jsonb not null default '["Pinduoduo","Taobao","1688","Olive Young","Khác"]'::jsonb,
  reserve_target integer not null default 650000 check (reserve_target >= 0),
  profit_ratio jsonb not null default '[33.3333,33.3333,33.3334]'::jsonb,
  invoice_seq integer not null default 1 check (invoice_seq >= 1),
  updated_at timestamptz not null default now(),
  updated_by text
);

insert into public.app_settings (id)
values (1)
on conflict (id) do nothing;

create table if not exists public.bank_settings (
  id smallint primary key default 1 check (id = 1),
  bank_name text not null default '',
  bin text not null default '',
  account_number text not null default '',
  account_holder text not null default '',
  updated_at timestamptz not null default now(),
  updated_by text
);

insert into public.bank_settings (id)
values (1)
on conflict (id) do nothing;

-- ----------------------------------------------------------------------------
-- 4. Nghiệp vụ lõi: Khách hàng, Sản phẩm, Biến động kho, Lịch sử tính giá
-- ----------------------------------------------------------------------------
create table if not exists public.customers (
  id text primary key,
  name text not null,
  phone text not null default '',
  default_address text not null default '',
  addresses jsonb not null default '[]'::jsonb,
  note text not null default '',
  updated_at timestamptz not null default now()
);

create table if not exists public.products (
  id text primary key,
  name text not null,
  sku text not null default '',
  cost integer not null default 0 check (cost >= 0),
  price integer not null default 0 check (price >= 0),
  stock integer not null default 0 check (stock >= 0),
  min_stock integer not null default 0 check (min_stock >= 0),
  archived boolean not null default false,
  updated_at timestamptz not null default now()
);

create table if not exists public.inventory_movements (
  id text primary key,
  product_id text not null,
  movement_type text not null,
  quantity_delta integer not null,
  note text not null default '',
  created_by text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.pricing_history (
  id text primary key,
  product_id text,
  currency text not null default 'CNY',
  source_price numeric(14,4) not null default 0,
  exchange_rate integer not null default 0,
  fee_pct numeric(6,2) not null default 0,
  ship_vnd integer not null default 0,
  extra_vnd integer not null default 0,
  markup_pct numeric(6,2) not null default 0,
  cost_vnd integer not null default 0,
  sell_vnd integer not null default 0,
  final_vnd integer not null default 0,
  created_by text not null default '',
  created_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 5. Hóa đơn POS, Thanh toán, Hoàn tiền, Đơn mua hàng đa sàn & Vận đơn
-- ----------------------------------------------------------------------------
create table if not exists public.invoices (
  id text primary key,
  created_at timestamptz not null default now(),
  status text not null default 'saved' check (status in ('draft', 'saved')),
  order_status text not null default 'Chưa đặt hàng',
  prev_order_status text,
  cancel_reason text not null default '',
  received_at timestamptz,
  customer_id text,
  customer_snapshot jsonb not null default '{}'::jsonb,
  items jsonb not null default '[]'::jsonb,
  discount_pct numeric(6,2) not null default 0,
  discount_vnd integer not null default 0,
  ship_vnd integer not null default 25000,
  charges jsonb not null default '[]'::jsonb,
  internal_costs jsonb not null default '[]'::jsonb,
  note text not null default '',
  cod_note text not null default '',
  deposit_pct numeric(6,2) not null default 50,
  payments jsonb not null default '[]'::jsonb,
  refunds jsonb not null default '[]'::jsonb,
  purchase_orders jsonb not null default '[]'::jsonb,
  logs jsonb not null default '[]'::jsonb,
  created_by text not null default '',
  updated_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 6. Tài chính: Quỹ, Thu chi thủ công, Vốn góp, Chia lợi nhuận, Nhật ký
-- ----------------------------------------------------------------------------
create table if not exists public.cash_accounts (
  id text primary key,
  name text not null,
  opening_balance integer not null default 0,
  updated_at timestamptz not null default now()
);

insert into public.cash_accounts (id, name, opening_balance)
values
  ('bank', 'Ngân hàng', 0),
  ('cash', 'Tiền mặt', 0)
on conflict (id) do nothing;

create table if not exists public.manual_transactions (
  id text primary key,
  occurred_at timestamptz not null default now(),
  direction smallint not null check (direction in (-1, 1)),
  category text not null,
  base_category text,
  amount integer not null check (amount > 0),
  account_id text not null,
  invoice_id text,
  description text not null default '',
  kind text not null default 'op',
  is_reversed boolean not null default false,
  reverses_id text,
  created_by text not null default ''
);

create table if not exists public.capital_entries (
  id text primary key,
  occurred_at timestamptz not null default now(),
  admin_id smallint not null check (admin_id in (1, 2, 3)),
  kind text not null check (kind in ('in', 'out')),
  amount integer not null check (amount > 0),
  account_id text not null,
  note text not null default '',
  created_by text not null default ''
);

create table if not exists public.profit_distributions (
  id text primary key,
  period text unique not null,
  profit integer not null,
  cash_balance integer not null,
  reserve_target integer not null,
  retained integer not null,
  distributed integer not null,
  shares jsonb not null default '[0,0,0]'::jsonb,
  account_id text not null default 'bank',
  has_estimated_cogs boolean not null default false,
  created_by text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.audit_logs (
  id text primary key,
  occurred_at timestamptz not null default now(),
  actor_name text not null,
  actor_email text,
  action text not null,
  entity text not null,
  prev_value text,
  next_value text
);

-- Indexes phục vụ tìm kiếm & đối soát nhanh
create index if not exists idx_invoices_created_at on public.invoices (created_at desc);
create index if not exists idx_invoices_order_status on public.invoices (order_status);
create index if not exists idx_manual_tx_occurred_at on public.manual_transactions (occurred_at desc);
create index if not exists idx_audit_logs_occurred_at on public.audit_logs (occurred_at desc);

-- ----------------------------------------------------------------------------
-- 7. Row Level Security (RLS) — Khóa chặt cho đúng 3 admin hoạt động
-- ----------------------------------------------------------------------------
do $$
declare
  tbl text;
  all_tables text[] := array[
    'admin_users',
    'sync_meta',
    'app_settings',
    'bank_settings',
    'customers',
    'products',
    'inventory_movements',
    'pricing_history',
    'invoices',
    'cash_accounts',
    'manual_transactions',
    'capital_entries',
    'profit_distributions',
    'audit_logs'
  ];
begin
  foreach tbl in array all_tables loop
    execute format('alter table public.%I enable row level security;', tbl);
    execute format('alter table public.%I force row level security;', tbl);
  end loop;
end $$;

-- Chính sách đọc/ghi cho các bảng vận hành (chỉ 3 admin hoạt động)
do $$
declare
  tbl text;
  rw_tables text[] := array[
    'admin_users',
    'sync_meta',
    'app_settings',
    'bank_settings',
    'customers',
    'products',
    'inventory_movements',
    'pricing_history',
    'invoices',
    'cash_accounts',
    'manual_transactions',
    'capital_entries'
  ];
begin
  foreach tbl in array rw_tables loop
    execute format('drop policy if exists admin_full_access on public.%I;', tbl);
    execute format(
      'create policy admin_full_access on public.%I for all to authenticated using (public.is_active_admin()) with check (public.is_active_admin());',
      tbl
    );
  end loop;
end $$;

-- Bảng bất biến (append-only): chỉ cho SELECT và INSERT, cấm UPDATE/DELETE trực tiếp
drop policy if exists admin_read_dist on public.profit_distributions;
create policy admin_read_dist on public.profit_distributions
  for select to authenticated using (public.is_active_admin());

drop policy if exists admin_insert_dist on public.profit_distributions;
create policy admin_insert_dist on public.profit_distributions
  for insert to authenticated with check (public.is_active_admin());

drop policy if exists admin_read_audit on public.audit_logs;
create policy admin_read_audit on public.audit_logs
  for select to authenticated using (public.is_active_admin());

drop policy if exists admin_insert_audit on public.audit_logs;
create policy admin_insert_audit on public.audit_logs
  for insert to authenticated with check (public.is_active_admin());

-- ----------------------------------------------------------------------------
-- 8. RPC xác thực admin, đổi mật khẩu bắt buộc & đồng bộ nguyên tử
-- ----------------------------------------------------------------------------
create or replace function public.sync_my_admin_login()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_uid uuid := auth.uid();
  v_row public.admin_users%rowtype;
begin
  if v_uid is null or v_email = '' then
    raise exception 'Chưa đăng nhập.';
  end if;

  select * into v_row
  from public.admin_users
  where lower(email) = v_email;

  if not found then
    raise exception 'Email % không thuộc danh sách 3 quản trị viên CHAYGO.ORDER.', v_email;
  end if;

  if not v_row.is_active then
    raise exception 'Tài khoản quản trị % đang bị tạm khóa.', v_row.display_name;
  end if;

  update public.admin_users
  set auth_user_id = v_uid,
      last_login_at = now(),
      updated_at = now()
  where id = v_row.id
  returning * into v_row;

  return jsonb_build_object(
    'id', v_row.id,
    'n', v_row.display_name,
    'e', v_row.email,
    'st', case when v_row.is_active then 'on' else 'off' end,
    'mustChangePassword', v_row.must_change_password,
    'll', extract(epoch from v_row.last_login_at) * 1000
  );
end;
$$;

create or replace function public.mark_password_changed()
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
begin
  if not public.is_active_admin() then
    raise exception 'Không có quyền thực hiện thao tác này.';
  end if;

  update public.admin_users
  set must_change_password = false,
      updated_at = now()
  where lower(email) = v_email;

  return true;
end;
$$;

-- Đọc toàn bộ workspace trong 1 lượt gọi nguyên tử
create or replace function public.load_workspace_snapshot()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_meta public.sync_meta%rowtype;
  v_cfg public.app_settings%rowtype;
  v_bank public.bank_settings%rowtype;
begin
  if not public.is_active_admin() then
    raise exception 'Truy cập bị từ chối: chỉ 3 admin được cấp quyền.';
  end if;

  select * into v_meta from public.sync_meta where id = 1;
  select * into v_cfg from public.app_settings where id = 1;
  select * into v_bank from public.bank_settings where id = 1;

  return jsonb_build_object(
    'version', coalesce(v_meta.version, 1),
    'updatedAt', coalesce(extract(epoch from v_meta.updated_at) * 1000, 0),
    'bank', jsonb_build_object(
      'bank', coalesce(v_bank.bank_name, ''),
      'bin', coalesce(v_bank.bin, ''),
      'acc', coalesce(v_bank.account_number, ''),
      'holder', coalesce(v_bank.account_holder, '')
    ),
    'data', jsonb_build_object(
      'seq', coalesce(v_cfg.invoice_seq, 1),
      'target', coalesce(v_cfg.reserve_target, 650000),
      'ratio', coalesce(v_cfg.profit_ratio, '[33.3333,33.3333,33.3334]'::jsonb),
      'cfg', jsonb_build_object(
        'name', coalesce(v_cfg.shop_name, 'CHAYGO.ORDER'),
        'footer', coalesce(v_cfg.receipt_footer, 'CẢM ƠN QUÝ KHÁCH'),
        'cny', coalesce(v_cfg.cny_rate, 4200),
        'usd', coalesce(v_cfg.usd_rate, 26500),
        'fee', coalesce(v_cfg.fee_percent, 2),
        'cnShip', coalesce(v_cfg.cn_ship_vnd, 15000),
        'mk', coalesce(v_cfg.default_markup, 30),
        'ship', coalesce(v_cfg.default_ship_vnd, 25000),
        'dep', coalesce(v_cfg.default_deposit_pct, 50),
        'platforms', coalesce(v_cfg.platforms, '["Pinduoduo","Taobao","1688","Olive Young","Khác"]'::jsonb)
      ),
      'adm', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', a.id,
          'n', a.display_name,
          'e', a.email,
          'st', case when a.is_active then 'on' else 'off' end,
          'mustChangePassword', a.must_change_password,
          'll', case when a.last_login_at is null then null else floor(extract(epoch from a.last_login_at) * 1000) end
        ) order by a.id)
        from public.admin_users a
      ), '[]'::jsonb),
      'cust', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', c.id,
          'n', c.name,
          'p', c.phone,
          'a', c.default_address,
          'addrs', c.addresses,
          'note', c.note
        ) order by c.updated_at asc)
        from public.customers c
      ), '[]'::jsonb),
      'prod', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', p.id,
          'n', p.name,
          'sku', p.sku,
          'cost', p.cost,
          'p', p.price,
          'stock', p.stock,
          'min', p.min_stock,
          'arch', p.archived,
          'upd', floor(extract(epoch from p.updated_at) * 1000)
        ) order by p.updated_at asc)
        from public.products p
      ), '[]'::jsonb),
      'mv', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', m.id,
          'pid', m.product_id,
          't', m.movement_type,
          'q', m.quantity_delta,
          'note', m.note,
          'by', m.created_by,
          'at', floor(extract(epoch from m.created_at) * 1000)
        ) order by m.created_at desc)
        from public.inventory_movements m
      ), '[]'::jsonb),
      'calc', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', h.id,
          'pid', h.product_id,
          'cur', h.currency,
          'price', h.source_price,
          'rate', h.exchange_rate,
          'fee', h.fee_pct,
          'ship', h.ship_vnd,
          'extra', h.extra_vnd,
          'mk', h.markup_pct,
          'cost', h.cost_vnd,
          'sell', h.sell_vnd,
          'final', h.final_vnd,
          'by', h.created_by,
          'at', floor(extract(epoch from h.created_at) * 1000)
        ) order by h.created_at desc)
        from public.pricing_history h
      ), '[]'::jsonb),
      'inv', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', i.id,
          'at', floor(extract(epoch from i.created_at) * 1000),
          'st', i.status,
          'ord', i.order_status,
          'prevOrd', i.prev_order_status,
          'cancel', i.cancel_reason,
          'recvAt', case when i.received_at is null then null else floor(extract(epoch from i.received_at) * 1000) end,
          'cust', i.customer_snapshot,
          'items', i.items,
          'pct', i.discount_pct,
          'disc', i.discount_vnd,
          'ship', i.ship_vnd,
          'chg', i.charges,
          'costs', i.internal_costs,
          'note', i.note,
          'codNote', i.cod_note,
          'dep', i.deposit_pct,
          'pays', i.payments,
          'refunds', i.refunds,
          'tb', i.purchase_orders,
          'log', i.logs,
          'by', i.created_by
        ) order by i.created_at desc)
        from public.invoices i
      ), '[]'::jsonb),
      'acc', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', acc.id,
          'n', acc.name,
          'open', acc.opening_balance
        ) order by acc.id)
        from public.cash_accounts acc
      ), '[]'::jsonb),
      'ft', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', f.id,
          'at', floor(extract(epoch from f.occurred_at) * 1000),
          'dir', f.direction,
          'cat', f.category,
          'bc', f.base_category,
          'amt', f.amount,
          'acct', f.account_id,
          'inv', coalesce(f.invoice_id, ''),
          'd', f.description,
          'k', f.kind,
          'rvd', case when f.is_reversed then 1 else 0 end,
          'rev', f.reverses_id,
          'by', f.created_by
        ) order by f.occurred_at desc)
        from public.manual_transactions f
      ), '[]'::jsonb),
      'cap', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', c.id,
          'at', floor(extract(epoch from c.occurred_at) * 1000),
          'adm', c.admin_id,
          'kind', c.kind,
          'amt', c.amount,
          'acct', c.account_id,
          'note', c.note,
          'by', c.created_by
        ) order by c.occurred_at desc)
        from public.capital_entries c
      ), '[]'::jsonb),
      'dist', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', d.id,
          'at', floor(extract(epoch from d.created_at) * 1000),
          'period', d.period,
          'profit', d.profit,
          'cash', d.cash_balance,
          'target', d.reserve_target,
          'retain', d.retained,
          'distr', d.distributed,
          'shares', d.shares,
          'acct', d.account_id,
          'est', case when d.has_estimated_cogs then 1 else 0 end,
          'by', d.created_by
        ) order by d.created_at asc)
        from public.profit_distributions d
      ), '[]'::jsonb),
      'audit', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', l.id,
          'at', floor(extract(epoch from l.occurred_at) * 1000),
          'by', l.actor_name,
          'act', l.action,
          'ent', l.entity,
          'prev', l.prev_value,
          'next', l.next_value
        ) order by l.occurred_at desc)
        from (select * from public.audit_logs order by occurred_at desc limit 500) l
      ), '[]'::jsonb)
    )
  );
end;
$$;

-- Ghi đồng bộ nguyên tử kèm kiểm tra version chống ghi đè giữa 3 admin
create or replace function public.save_workspace_snapshot(
  p_expected_version bigint,
  p_data jsonb,
  p_bank jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_cur_version bigint;
  v_next_version bigint;
  v_cfg jsonb := coalesce(p_data -> 'cfg', '{}'::jsonb);
begin
  if not public.is_active_admin() then
    raise exception 'Truy cập bị từ chối: chỉ 3 admin được cấp quyền.';
  end if;

  select version into v_cur_version
  from public.sync_meta
  where id = 1
  for update;

  if p_expected_version is not null and v_cur_version <> p_expected_version then
    return jsonb_build_object(
      'conflict', true,
      'serverVersion', v_cur_version
    );
  end if;

  -- 1. Cài đặt hệ thống
  update public.app_settings
  set shop_name = coalesce(v_cfg ->> 'name', shop_name),
      receipt_footer = coalesce(v_cfg ->> 'footer', receipt_footer),
      cny_rate = coalesce((v_cfg ->> 'cny')::integer, cny_rate),
      usd_rate = coalesce((v_cfg ->> 'usd')::integer, usd_rate),
      fee_percent = coalesce((v_cfg ->> 'fee')::numeric, fee_percent),
      cn_ship_vnd = coalesce((v_cfg ->> 'cnShip')::integer, cn_ship_vnd),
      default_markup = coalesce((v_cfg ->> 'mk')::numeric, default_markup),
      default_ship_vnd = coalesce((v_cfg ->> 'ship')::integer, default_ship_vnd),
      default_deposit_pct = coalesce((v_cfg ->> 'dep')::numeric, default_deposit_pct),
      platforms = coalesce(v_cfg -> 'platforms', platforms),
      reserve_target = coalesce((p_data ->> 'target')::integer, reserve_target),
      profit_ratio = coalesce(p_data -> 'ratio', profit_ratio),
      invoice_seq = coalesce((p_data ->> 'seq')::integer, invoice_seq),
      updated_at = now(),
      updated_by = v_email
  where id = 1;

  -- 2. Cấu hình ngân hàng VietQR
  if p_bank is not null then
    update public.bank_settings
    set bank_name = coalesce(p_bank ->> 'bank', ''),
        bin = coalesce(p_bank ->> 'bin', ''),
        account_number = coalesce(p_bank ->> 'acc', ''),
        account_holder = coalesce(p_bank ->> 'holder', ''),
        updated_at = now(),
        updated_by = v_email
    where id = 1;
  end if;

  -- 3. Cập nhật tên/trạng thái 3 admin (không sửa email whitelist từ client nếu trái quy tắc)
  update public.admin_users a
  set display_name = coalesce(src.n, a.display_name),
      is_active = coalesce(src.st = 'on', a.is_active),
      updated_at = now()
  from jsonb_to_recordset(coalesce(p_data -> 'adm', '[]'::jsonb)) as src(id smallint, n text, st text)
  where a.id = src.id;

  -- 4. Đồng bộ khách hàng
  delete from public.customers
  where id not in (
    select (elem ->> 'id') from jsonb_array_elements(coalesce(p_data -> 'cust', '[]'::jsonb)) elem
  );
  insert into public.customers (id, name, phone, default_address, addresses, note, updated_at)
  select
    (elem ->> 'id'),
    coalesce(elem ->> 'n', 'Khách'),
    coalesce(elem ->> 'p', ''),
    coalesce(elem ->> 'a', ''),
    coalesce(elem -> 'addrs', '[]'::jsonb),
    coalesce(elem ->> 'note', ''),
    now()
  from jsonb_array_elements(coalesce(p_data -> 'cust', '[]'::jsonb)) elem
  on conflict (id) do update
    set name = excluded.name,
        phone = excluded.phone,
        default_address = excluded.default_address,
        addresses = excluded.addresses,
        note = excluded.note,
        updated_at = now();

  -- 5. Đồng bộ sản phẩm
  delete from public.products
  where id not in (
    select (elem ->> 'id') from jsonb_array_elements(coalesce(p_data -> 'prod', '[]'::jsonb)) elem
  );
  insert into public.products (id, name, sku, cost, price, stock, min_stock, archived, updated_at)
  select
    (elem ->> 'id'),
    coalesce(elem ->> 'n', ''),
    coalesce(elem ->> 'sku', ''),
    coalesce((elem ->> 'cost')::integer, 0),
    coalesce((elem ->> 'p')::integer, 0),
    coalesce((elem ->> 'stock')::integer, 0),
    coalesce((elem ->> 'min')::integer, 0),
    coalesce((elem ->> 'arch')::boolean, false),
    case when (elem ->> 'upd') is not null then to_timestamp((elem ->> 'upd')::double precision / 1000.0) else now() end
  from jsonb_array_elements(coalesce(p_data -> 'prod', '[]'::jsonb)) elem
  on conflict (id) do update
    set name = excluded.name,
        sku = excluded.sku,
        cost = excluded.cost,
        price = excluded.price,
        stock = excluded.stock,
        min_stock = excluded.min_stock,
        archived = excluded.archived,
        updated_at = excluded.updated_at;

  -- 6. Biến động kho (append-only insert)
  insert into public.inventory_movements (id, product_id, movement_type, quantity_delta, note, created_by, created_at)
  select
    (elem ->> 'id'),
    coalesce(elem ->> 'pid', ''),
    coalesce(elem ->> 't', ''),
    coalesce((elem ->> 'q')::integer, 0),
    coalesce(elem ->> 'note', ''),
    coalesce(elem ->> 'by', ''),
    to_timestamp(coalesce((elem ->> 'at')::double precision, extract(epoch from now()) * 1000) / 1000.0)
  from jsonb_array_elements(coalesce(p_data -> 'mv', '[]'::jsonb)) elem
  on conflict (id) do nothing;

  -- 7. Lịch sử tính giá (append-only insert)
  insert into public.pricing_history (
    id, product_id, currency, source_price, exchange_rate, fee_pct,
    ship_vnd, extra_vnd, markup_pct, cost_vnd, sell_vnd, final_vnd, created_by, created_at
  )
  select
    coalesce(elem ->> 'id', 'C' || coalesce(elem ->> 'at', '')),
    elem ->> 'pid',
    coalesce(elem ->> 'cur', 'CNY'),
    coalesce((elem ->> 'price')::numeric, 0),
    coalesce((elem ->> 'rate')::integer, 0),
    coalesce((elem ->> 'fee')::numeric, 0),
    coalesce((elem ->> 'ship')::integer, 0),
    coalesce((elem ->> 'extra')::integer, 0),
    coalesce((elem ->> 'mk')::numeric, 0),
    coalesce((elem ->> 'cost')::integer, 0),
    coalesce((elem ->> 'sell')::integer, 0),
    coalesce((elem ->> 'final')::integer, 0),
    coalesce(elem ->> 'by', ''),
    to_timestamp(coalesce((elem ->> 'at')::double precision, extract(epoch from now()) * 1000) / 1000.0)
  from jsonb_array_elements(coalesce(p_data -> 'calc', '[]'::jsonb)) elem
  on conflict (id) do nothing;

  -- 8. Hóa đơn & Đơn mua hàng đa sàn
  delete from public.invoices
  where id not in (
    select (elem ->> 'id') from jsonb_array_elements(coalesce(p_data -> 'inv', '[]'::jsonb)) elem
  );
  insert into public.invoices (
    id, created_at, status, order_status, prev_order_status, cancel_reason, received_at,
    customer_id, customer_snapshot, items, discount_pct, discount_vnd, ship_vnd,
    charges, internal_costs, note, cod_note, deposit_pct, payments, refunds,
    purchase_orders, logs, created_by, updated_at
  )
  select
    (elem ->> 'id'),
    to_timestamp(coalesce((elem ->> 'at')::double precision, extract(epoch from now()) * 1000) / 1000.0),
    coalesce(elem ->> 'st', 'saved'),
    coalesce(elem ->> 'ord', 'Chưa đặt hàng'),
    elem ->> 'prevOrd',
    coalesce(elem ->> 'cancel', ''),
    case when (elem ->> 'recvAt') is not null then to_timestamp((elem ->> 'recvAt')::double precision / 1000.0) else null end,
    elem -> 'cust' ->> 'id',
    coalesce(elem -> 'cust', '{}'::jsonb),
    coalesce(elem -> 'items', '[]'::jsonb),
    coalesce((elem ->> 'pct')::numeric, 0),
    coalesce((elem ->> 'disc')::integer, 0),
    coalesce((elem ->> 'ship')::integer, 0),
    coalesce(elem -> 'chg', '[]'::jsonb),
    coalesce(elem -> 'costs', '[]'::jsonb),
    coalesce(elem ->> 'note', ''),
    coalesce(elem ->> 'codNote', ''),
    coalesce((elem ->> 'dep')::numeric, 50),
    coalesce(elem -> 'pays', '[]'::jsonb),
    coalesce(elem -> 'refunds', '[]'::jsonb),
    coalesce(elem -> 'tb', '[]'::jsonb),
    coalesce(elem -> 'log', '[]'::jsonb),
    coalesce(elem ->> 'by', ''),
    now()
  from jsonb_array_elements(coalesce(p_data -> 'inv', '[]'::jsonb)) elem
  on conflict (id) do update
    set status = excluded.status,
        order_status = excluded.order_status,
        prev_order_status = excluded.prev_order_status,
        cancel_reason = excluded.cancel_reason,
        received_at = excluded.received_at,
        customer_id = excluded.customer_id,
        customer_snapshot = excluded.customer_snapshot,
        items = excluded.items,
        discount_pct = excluded.discount_pct,
        discount_vnd = excluded.discount_vnd,
        ship_vnd = excluded.ship_vnd,
        charges = excluded.charges,
        internal_costs = excluded.internal_costs,
        note = excluded.note,
        cod_note = excluded.cod_note,
        deposit_pct = excluded.deposit_pct,
        payments = excluded.payments,
        refunds = excluded.refunds,
        purchase_orders = excluded.purchase_orders,
        logs = excluded.logs,
        updated_at = now();

  -- 9. Quỹ kinh doanh
  insert into public.cash_accounts (id, name, opening_balance, updated_at)
  select
    (elem ->> 'id'),
    coalesce(elem ->> 'n', ''),
    coalesce((elem ->> 'open')::integer, 0),
    now()
  from jsonb_array_elements(coalesce(p_data -> 'acc', '[]'::jsonb)) elem
  on conflict (id) do update
    set name = excluded.name,
        opening_balance = excluded.opening_balance,
        updated_at = now();

  -- 10. Giao dịch thủ công (không xóa cứng; chỉ insert mới hoặc đánh dấu rvd)
  insert into public.manual_transactions (
    id, occurred_at, direction, category, base_category, amount, account_id,
    invoice_id, description, kind, is_reversed, reverses_id, created_by
  )
  select
    (elem ->> 'id'),
    to_timestamp(coalesce((elem ->> 'at')::double precision, extract(epoch from now()) * 1000) / 1000.0),
    coalesce((elem ->> 'dir')::smallint, -1),
    coalesce(elem ->> 'cat', ''),
    elem ->> 'bc',
    coalesce((elem ->> 'amt')::integer, 1),
    coalesce(elem ->> 'acct', 'bank'),
    nullif(elem ->> 'inv', ''),
    coalesce(elem ->> 'd', ''),
    coalesce(elem ->> 'k', 'op'),
    coalesce((elem ->> 'rvd')::integer, 0) = 1,
    elem ->> 'rev',
    coalesce(elem ->> 'by', '')
  from jsonb_array_elements(coalesce(p_data -> 'ft', '[]'::jsonb)) elem
  on conflict (id) do update
    set is_reversed = excluded.is_reversed;

  -- 11. Vốn góp (append-only)
  insert into public.capital_entries (id, occurred_at, admin_id, kind, amount, account_id, note, created_by)
  select
    (elem ->> 'id'),
    to_timestamp(coalesce((elem ->> 'at')::double precision, extract(epoch from now()) * 1000) / 1000.0),
    coalesce((elem ->> 'adm')::smallint, 1),
    coalesce(elem ->> 'kind', 'in'),
    coalesce((elem ->> 'amt')::integer, 1),
    coalesce(elem ->> 'acct', 'bank'),
    coalesce(elem ->> 'note', ''),
    coalesce(elem ->> 'by', '')
  from jsonb_array_elements(coalesce(p_data -> 'cap', '[]'::jsonb)) elem
  on conflict (id) do nothing;

  -- 12. Chốt kỳ chia lợi nhuận (append-only, bất biến)
  insert into public.profit_distributions (
    id, period, profit, cash_balance, reserve_target, retained, distributed,
    shares, account_id, has_estimated_cogs, created_by, created_at
  )
  select
    (elem ->> 'id'),
    coalesce(elem ->> 'period', ''),
    coalesce((elem ->> 'profit')::integer, 0),
    coalesce((elem ->> 'cash')::integer, 0),
    coalesce((elem ->> 'target')::integer, 650000),
    coalesce((elem ->> 'retain')::integer, 0),
    coalesce((elem ->> 'distr')::integer, 0),
    coalesce(elem -> 'shares', '[0,0,0]'::jsonb),
    coalesce(elem ->> 'acct', 'bank'),
    coalesce((elem ->> 'est')::integer, 0) = 1,
    coalesce(elem ->> 'by', ''),
    to_timestamp(coalesce((elem ->> 'at')::double precision, extract(epoch from now()) * 1000) / 1000.0)
  from jsonb_array_elements(coalesce(p_data -> 'dist', '[]'::jsonb)) elem
  on conflict (period) do nothing;

  -- 13. Nhật ký hoạt động (append-only)
  insert into public.audit_logs (id, occurred_at, actor_name, actor_email, action, entity, prev_value, next_value)
  select
    (elem ->> 'id'),
    to_timestamp(coalesce((elem ->> 'at')::double precision, extract(epoch from now()) * 1000) / 1000.0),
    coalesce(elem ->> 'by', 'Hệ thống'),
    v_email,
    coalesce(elem ->> 'act', ''),
    coalesce(elem ->> 'ent', ''),
    elem ->> 'prev',
    elem ->> 'next'
  from jsonb_array_elements(coalesce(p_data -> 'audit', '[]'::jsonb)) elem
  on conflict (id) do nothing;

  -- 14. Tăng version đồng bộ -> kích hoạt Realtime tới các máy khác
  v_next_version := v_cur_version + 1;
  update public.sync_meta
  set version = v_next_version,
      updated_at = now(),
      updated_by_email = v_email
  where id = 1;

  return jsonb_build_object(
    'conflict', false,
    'version', v_next_version
  );
end;
$$;

-- Cấp quyền gọi RPC cho người dùng đã đăng nhập (bên trong RPC kiểm tra is_active_admin)
revoke all on function public.is_active_admin() from public;
grant execute on function public.is_active_admin() to authenticated;

revoke all on function public.sync_my_admin_login() from public;
grant execute on function public.sync_my_admin_login() to authenticated;

revoke all on function public.mark_password_changed() from public;
grant execute on function public.mark_password_changed() to authenticated;

revoke all on function public.load_workspace_snapshot() from public;
grant execute on function public.load_workspace_snapshot() to authenticated;

revoke all on function public.save_workspace_snapshot(bigint, jsonb, jsonb) from public;
grant execute on function public.save_workspace_snapshot(bigint, jsonb, jsonb) to authenticated;

-- Bật Supabase Realtime cho bảng sync_meta để 3 admin nhận thông báo cập nhật ngay lập tức
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.sync_meta;
    exception when duplicate_object then
      null;
    end;
  end if;
end $$;
