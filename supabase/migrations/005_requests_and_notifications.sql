-- ============================================================================
-- CHAYGO.ORDER — Migration 005
-- 1. Bảng `public.request_slips` (Phiếu yêu cầu chi / hoàn tiền giữa 3 Admin)
-- 2. Bảng `public.notifications` (Thông báo đẩy phân quyền người nhận)
-- 3. Cập nhật `load_workspace_snapshot()` & `save_workspace_snapshot()` + Realtime
-- ============================================================================

create table if not exists public.request_slips (
  id text primary key,
  sender_id smallint not null references public.admin_users(id) on delete cascade,
  sender_name text not null default '',
  recipient_ids jsonb not null default '[]'::jsonb,
  recipient_mode text not null default 'single',
  category text not null default '',
  base_category text not null default 'Mua hàng',
  cny_amount numeric(14,2) not null default 0,
  amount integer not null check (amount > 0),
  account_id text not null default 'bank',
  invoice_id text not null default '',
  title text not null default '',
  note text not null default '',
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  decided_by text not null default '',
  decided_by_id smallint,
  decided_at timestamptz,
  decision_note text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists idx_request_slips_created_at
  on public.request_slips (created_at desc);

create table if not exists public.notifications (
  id text primary key,
  type text not null default 'info',
  title text not null default '',
  body text not null default '',
  route text not null default 'tong-quan',
  ref_id text not null default '',
  sender_id smallint,
  sender_name text not null default '',
  recipient_ids jsonb not null default '[]'::jsonb,
  read_by jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_notifications_created_at
  on public.notifications (created_at desc);

alter table public.request_slips enable row level security;
alter table public.request_slips force row level security;

drop policy if exists admin_full_access on public.request_slips;
create policy admin_full_access on public.request_slips
  for all to authenticated
  using (public.is_active_admin())
  with check (public.is_active_admin());

alter table public.notifications enable row level security;
alter table public.notifications force row level security;

drop policy if exists admin_full_access on public.notifications;
create policy admin_full_access on public.notifications
  for all to authenticated
  using (public.is_active_admin())
  with check (public.is_active_admin());

-- Cập nhật load_workspace_snapshot() trả về thêm reqSlips và notifications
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

  update public.reset_requests
  set status = 'expired'
  where status = 'pending' and expires_at < now();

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
        'cny', coalesce(v_cfg.cny_rate, 4100),
        'cnAdd', coalesce(v_cfg.cn_add, 1),
        'cnFixedFee', coalesce(v_cfg.cn_fixed_fee, 12000),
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
          'avatar', coalesce(a.avatar_url, ''),
          'mustChangePassword', a.must_change_password,
          'll', case when a.last_login_at is null then null else floor(extract(epoch from a.last_login_at) * 1000) end
        ) order by a.id)
        from public.admin_users a
      ), '[]'::jsonb),
      'resetRequests', coalesce((
        select jsonb_agg(public.reset_request_to_json(r) order by r.created_at desc)
        from (select * from public.reset_requests order by created_at desc limit 10) r
      ), '[]'::jsonb),
      'reqSlips', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', rs.id,
          'senderId', rs.sender_id,
          'senderName', rs.sender_name,
          'recipientIds', rs.recipient_ids,
          'recipientMode', rs.recipient_mode,
          'cat', rs.category,
          'baseCat', rs.base_category,
          'cny', rs.cny_amount,
          'amt', rs.amount,
          'acct', rs.account_id,
          'invId', rs.invoice_id,
          'title', rs.title,
          'note', rs.note,
          'status', rs.status,
          'decidedBy', rs.decided_by,
          'decidedById', rs.decided_by_id,
          'decidedAt', case when rs.decided_at is null then null else floor(extract(epoch from rs.decided_at) * 1000) end,
          'decisionNote', rs.decision_note,
          'createdAt', floor(extract(epoch from rs.created_at) * 1000)
        ) order by rs.created_at desc)
        from (select * from public.request_slips order by created_at desc limit 200) rs
      ), '[]'::jsonb),
      'notifications', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', nt.id,
          'type', nt.type,
          'title', nt.title,
          'body', nt.body,
          'route', nt.route,
          'refId', nt.ref_id,
          'senderId', nt.sender_id,
          'senderName', nt.sender_name,
          'recipientIds', nt.recipient_ids,
          'readBy', nt.read_by,
          'at', floor(extract(epoch from nt.created_at) * 1000)
        ) order by nt.created_at desc)
        from (select * from public.notifications order by created_at desc limit 200) nt
      ), '[]'::jsonb),
      'trackNotes', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', tn.id,
          'code', tn.code,
          'product', tn.product,
          'platform', tn.platform,
          'carrier', tn.carrier,
          'invId', tn.inv_id,
          'status', tn.status,
          'note', tn.note,
          'by', tn.created_by,
          'at', floor(extract(epoch from tn.created_at) * 1000),
          'upd', floor(extract(epoch from tn.updated_at) * 1000)
        ) order by tn.created_at desc)
        from public.tracking_notes tn
      ), '[]'::jsonb),
      'personalNotes', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', pn.id,
          'ownerId', pn.owner_id,
          'ownerName', pn.owner_name,
          'title', pn.title,
          'body', pn.body,
          'pinned', pn.pinned,
          'at', floor(extract(epoch from pn.created_at) * 1000),
          'upd', floor(extract(epoch from pn.updated_at) * 1000)
        ) order by pn.pinned desc, pn.updated_at desc)
        from public.personal_notes pn
      ), '[]'::jsonb),
      'cust', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', c.id,
          'n', c.name,
          'p', c.phone,
          'a', c.default_address,
          'addrs', c.addresses,
          'note', c.note,
          'deleted', c.deleted,
          'deletedAt', case when c.deleted_at is null then null else floor(extract(epoch from c.deleted_at) * 1000) end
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
          'deleted', p.deleted,
          'deletedAt', case when p.deleted_at is null then null else floor(extract(epoch from p.deleted_at) * 1000) end,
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
          'dep', i.deposit_pct,
          'pays', i.payments,
          'refunds', i.refunds,
          'tb', i.purchase_orders,
          'log', i.logs,
          'stockDeducted', i.stock_deducted,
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

-- Cập nhật save_workspace_snapshot() đồng bộ thêm request_slips và notifications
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

  update public.app_settings
  set shop_name = coalesce(v_cfg ->> 'name', shop_name),
      receipt_footer = coalesce(v_cfg ->> 'footer', receipt_footer),
      cny_rate = coalesce((v_cfg ->> 'cny')::integer, cny_rate),
      cn_add = coalesce((v_cfg ->> 'cnAdd')::numeric, cn_add),
      cn_fixed_fee = coalesce((v_cfg ->> 'cnFixedFee')::integer, cn_fixed_fee),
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

  update public.admin_users a
  set display_name = coalesce(src.n, a.display_name),
      is_active = coalesce(src.st = 'on', a.is_active),
      updated_at = now()
  from jsonb_to_recordset(coalesce(p_data -> 'adm', '[]'::jsonb)) as src(id smallint, n text, st text)
  where a.id = src.id;

  delete from public.customers
  where id not in (
    select (elem ->> 'id') from jsonb_array_elements(coalesce(p_data -> 'cust', '[]'::jsonb)) elem
  );
  insert into public.customers (id, name, phone, default_address, addresses, note, deleted, deleted_at, updated_at)
  select
    (elem ->> 'id'),
    coalesce(elem ->> 'n', 'Khách'),
    coalesce(elem ->> 'p', ''),
    coalesce(elem ->> 'a', ''),
    coalesce(elem -> 'addrs', '[]'::jsonb),
    coalesce(elem ->> 'note', ''),
    coalesce((elem ->> 'deleted')::boolean, false),
    case when (elem ->> 'deletedAt') is not null then to_timestamp((elem ->> 'deletedAt')::double precision / 1000.0) else null end,
    now()
  from jsonb_array_elements(coalesce(p_data -> 'cust', '[]'::jsonb)) elem
  on conflict (id) do update
    set name = excluded.name,
        phone = excluded.phone,
        default_address = excluded.default_address,
        addresses = excluded.addresses,
        note = excluded.note,
        deleted = excluded.deleted,
        deleted_at = excluded.deleted_at,
        updated_at = now();

  delete from public.products
  where id not in (
    select (elem ->> 'id') from jsonb_array_elements(coalesce(p_data -> 'prod', '[]'::jsonb)) elem
  );
  insert into public.products (id, name, sku, cost, price, stock, min_stock, archived, deleted, deleted_at, updated_at)
  select
    (elem ->> 'id'),
    coalesce(elem ->> 'n', ''),
    coalesce(elem ->> 'sku', ''),
    coalesce((elem ->> 'cost')::integer, 0),
    coalesce((elem ->> 'p')::integer, 0),
    coalesce((elem ->> 'stock')::integer, 0),
    coalesce((elem ->> 'min')::integer, 0),
    coalesce((elem ->> 'arch')::boolean, false),
    coalesce((elem ->> 'deleted')::boolean, false),
    case when (elem ->> 'deletedAt') is not null then to_timestamp((elem ->> 'deletedAt')::double precision / 1000.0) else null end,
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
        deleted = excluded.deleted,
        deleted_at = excluded.deleted_at,
        updated_at = excluded.updated_at;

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

  insert into public.pricing_history (
    id, product_id, currency, source_price, exchange_rate, fee_pct,
    ship_vnd, extra_vnd, markup_pct, cost_vnd, sell_vnd, final_vnd, created_by, created_at
  )
  select
    coalesce(elem ->> 'id', 'C' || coalesce(elem ->> 'at', '')),
    elem ->> 'pid',
    coalesce(elem ->> 'cur', 'CNY'),
    coalesce((elem ->> 'price')::numeric, 0),
    coalesce((elem ->> 'rate')::integer, 4100),
    coalesce((elem ->> 'addCny')::numeric, 1),
    coalesce((elem ->> 'fixedFee')::integer, 12000),
    0,
    coalesce((elem ->> 'mk')::numeric, 30),
    coalesce((elem ->> 'cost')::integer, 0),
    coalesce((elem ->> 'sell')::integer, 0),
    coalesce((elem ->> 'final')::integer, 0),
    coalesce(elem ->> 'by', ''),
    to_timestamp(coalesce((elem ->> 'at')::double precision, extract(epoch from now()) * 1000) / 1000.0)
  from jsonb_array_elements(coalesce(p_data -> 'calc', '[]'::jsonb)) elem
  on conflict (id) do nothing;

  delete from public.invoices
  where id not in (
    select (elem ->> 'id') from jsonb_array_elements(coalesce(p_data -> 'inv', '[]'::jsonb)) elem
  );
  insert into public.invoices (
    id, created_at, status, order_status, prev_order_status, cancel_reason, received_at,
    customer_id, customer_snapshot, items, discount_pct, discount_vnd, ship_vnd,
    charges, internal_costs, note, cod_note, deposit_pct, payments, refunds,
    purchase_orders, logs, stock_deducted, created_by, updated_at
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
    '',
    coalesce((elem ->> 'dep')::numeric, 50),
    coalesce(elem -> 'pays', '[]'::jsonb),
    coalesce(elem -> 'refunds', '[]'::jsonb),
    coalesce(elem -> 'tb', '[]'::jsonb),
    coalesce(elem -> 'log', '[]'::jsonb),
    coalesce(elem -> 'stockDeducted', '{}'::jsonb),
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
        deposit_pct = excluded.deposit_pct,
        payments = excluded.payments,
        refunds = excluded.refunds,
        purchase_orders = excluded.purchase_orders,
        logs = excluded.logs,
        stock_deducted = excluded.stock_deducted,
        updated_at = now();

  if p_data ? 'trackNotes' then
    delete from public.tracking_notes
    where id not in (
      select (elem ->> 'id') from jsonb_array_elements(coalesce(p_data -> 'trackNotes', '[]'::jsonb)) elem
    );
    insert into public.tracking_notes (
      id, code, product, platform, carrier, inv_id, status, note, created_by, created_at, updated_at
    )
    select
      (elem ->> 'id'),
      coalesce(elem ->> 'code', ''),
      coalesce(elem ->> 'product', ''),
      coalesce(elem ->> 'platform', 'Taobao'),
      coalesce(elem ->> 'carrier', ''),
      coalesce(elem ->> 'invId', ''),
      coalesce(elem ->> 'status', 'Đang vận chuyển'),
      coalesce(elem ->> 'note', ''),
      coalesce(elem ->> 'by', ''),
      to_timestamp(coalesce((elem ->> 'at')::double precision, extract(epoch from now()) * 1000) / 1000.0),
      to_timestamp(coalesce((elem ->> 'upd')::double precision, extract(epoch from now()) * 1000) / 1000.0)
    from jsonb_array_elements(coalesce(p_data -> 'trackNotes', '[]'::jsonb)) elem
    on conflict (id) do update
      set code = excluded.code,
          product = excluded.product,
          platform = excluded.platform,
          carrier = excluded.carrier,
          inv_id = excluded.inv_id,
          status = excluded.status,
          note = excluded.note,
          updated_at = excluded.updated_at;
  end if;

  if p_data ? 'personalNotes' then
    delete from public.personal_notes
    where id not in (
      select (elem ->> 'id') from jsonb_array_elements(coalesce(p_data -> 'personalNotes', '[]'::jsonb)) elem
    );
    insert into public.personal_notes (
      id, owner_id, owner_name, title, body, pinned, created_at, updated_at
    )
    select
      (elem ->> 'id'),
      coalesce((elem ->> 'ownerId')::smallint, 1),
      coalesce(elem ->> 'ownerName', ''),
      coalesce(elem ->> 'title', ''),
      coalesce(elem ->> 'body', ''),
      coalesce((elem ->> 'pinned')::boolean, false),
      to_timestamp(coalesce((elem ->> 'at')::double precision, extract(epoch from now()) * 1000) / 1000.0),
      to_timestamp(coalesce((elem ->> 'upd')::double precision, extract(epoch from now()) * 1000) / 1000.0)
    from jsonb_array_elements(coalesce(p_data -> 'personalNotes', '[]'::jsonb)) elem
    on conflict (id) do update
      set title = excluded.title,
          body = excluded.body,
          pinned = excluded.pinned,
          updated_at = excluded.updated_at;
  end if;

  if p_data ? 'reqSlips' then
    delete from public.request_slips
    where id not in (
      select (elem ->> 'id') from jsonb_array_elements(coalesce(p_data -> 'reqSlips', '[]'::jsonb)) elem
    );
    insert into public.request_slips (
      id, sender_id, sender_name, recipient_ids, recipient_mode, category, base_category,
      cny_amount, amount, account_id, invoice_id, title, note, status,
      decided_by, decided_by_id, decided_at, decision_note, created_at
    )
    select
      (elem ->> 'id'),
      coalesce((elem ->> 'senderId')::smallint, 1),
      coalesce(elem ->> 'senderName', ''),
      coalesce(elem -> 'recipientIds', '[]'::jsonb),
      coalesce(elem ->> 'recipientMode', 'single'),
      coalesce(elem ->> 'cat', ''),
      coalesce(elem ->> 'baseCat', 'Mua hàng'),
      coalesce((elem ->> 'cny')::numeric, 0),
      greatest(1, coalesce((elem ->> 'amt')::integer, 1)),
      coalesce(elem ->> 'acct', 'bank'),
      coalesce(elem ->> 'invId', ''),
      coalesce(elem ->> 'title', ''),
      coalesce(elem ->> 'note', ''),
      coalesce(elem ->> 'status', 'pending'),
      coalesce(elem ->> 'decidedBy', ''),
      case when (elem ->> 'decidedById') is not null then (elem ->> 'decidedById')::smallint else null end,
      case when (elem ->> 'decidedAt') is not null then to_timestamp((elem ->> 'decidedAt')::double precision / 1000.0) else null end,
      coalesce(elem ->> 'decisionNote', ''),
      to_timestamp(coalesce((elem ->> 'createdAt')::double precision, extract(epoch from now()) * 1000) / 1000.0)
    from jsonb_array_elements(coalesce(p_data -> 'reqSlips', '[]'::jsonb)) elem
    on conflict (id) do update
      set status = excluded.status,
          decided_by = excluded.decided_by,
          decided_by_id = excluded.decided_by_id,
          decided_at = excluded.decided_at,
          decision_note = excluded.decision_note;
  end if;

  if p_data ? 'notifications' then
    delete from public.notifications
    where id not in (
      select (elem ->> 'id') from jsonb_array_elements(coalesce(p_data -> 'notifications', '[]'::jsonb)) elem
    );
    insert into public.notifications (
      id, type, title, body, route, ref_id, sender_id, sender_name, recipient_ids, read_by, created_at
    )
    select
      (elem ->> 'id'),
      coalesce(elem ->> 'type', 'info'),
      coalesce(elem ->> 'title', ''),
      coalesce(elem ->> 'body', ''),
      coalesce(elem ->> 'route', 'tong-quan'),
      coalesce(elem ->> 'refId', ''),
      case when (elem ->> 'senderId') is not null then (elem ->> 'senderId')::smallint else null end,
      coalesce(elem ->> 'senderName', ''),
      coalesce(elem -> 'recipientIds', '[]'::jsonb),
      coalesce(elem -> 'readBy', '[]'::jsonb),
      to_timestamp(coalesce((elem ->> 'at')::double precision, extract(epoch from now()) * 1000) / 1000.0)
    from jsonb_array_elements(coalesce(p_data -> 'notifications', '[]'::jsonb)) elem
    on conflict (id) do update
      set read_by = excluded.read_by;
  end if;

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

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.request_slips;
    exception when duplicate_object then
      null;
    end;
    begin
      alter publication supabase_realtime add table public.notifications;
    exception when duplicate_object then
      null;
    end;
  end if;
end $$;
