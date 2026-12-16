-- ============================================================================
-- CHAYGO.ORDER — Migration 003
-- 1. Avatar tùy chỉnh độc lập cho từng Admin (`admin_users.avatar_url`)
-- 2. RPC `get_login_admins()` & `update_my_avatar()`
-- 3. Bảng `reset_requests` + cơ chế đồng thuận 3/3 Admin & Reset Transaction ở Backend
-- ============================================================================

-- 1. Cột avatar_url cho 3 quản trị viên
alter table public.admin_users
  add column if not exists avatar_url text not null default '';

-- 2. RPC trả về danh sách tối giản 3 Admin cho màn hình chọn tài khoản (Bước 1 đăng nhập)
-- Chỉ trả về id, display_name, email, is_active, avatar_url — KHÔNG lộ bất kỳ dữ liệu nghiệp vụ nào.
create or replace function public.get_login_admins()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', a.id,
      'n', a.display_name,
      'e', a.email,
      'st', case when a.is_active then 'on' else 'off' end,
      'avatar', coalesce(a.avatar_url, '')
    ) order by a.id)
    from public.admin_users a
  ), '[]'::jsonb);
$$;

revoke all on function public.get_login_admins() from public;
grant execute on function public.get_login_admins() to anon, authenticated;

-- 3. RPC cập nhật avatar của CHÍNH Admin đang đăng nhập (không ảnh hưởng 2 Admin còn lại)
create or replace function public.update_my_avatar(p_avatar_url text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_clean text := trim(coalesce(p_avatar_url, ''));
  v_row public.admin_users%rowtype;
begin
  if not public.is_active_admin() then
    raise exception 'Truy cập bị từ chối: chỉ 3 admin được cấp quyền.';
  end if;

  if length(v_clean) > 400000 then
    raise exception 'Ảnh đại diện quá lớn. Vui lòng chọn ảnh gọn hơn.';
  end if;

  if v_clean <> '' and v_clean !~ '^(data:image/|https://)' then
    raise exception 'Định dạng ảnh đại diện không hợp lệ.';
  end if;

  update public.admin_users
  set avatar_url = v_clean,
      updated_at = now()
  where lower(email) = v_email
  returning * into v_row;

  update public.sync_meta
  set version = version + 1,
      updated_at = now(),
      updated_by_email = v_email
  where id = 1;

  insert into public.audit_logs (id, occurred_at, actor_name, actor_email, action, entity, prev_value, next_value)
  values (
    'AV' || floor(extract(epoch from now()) * 1000)::text,
    now(),
    v_row.display_name,
    v_email,
    case when v_clean = '' then 'Khôi phục avatar mặc định' else 'Cập nhật avatar quản trị viên' end,
    v_email,
    null,
    jsonb_build_object('hasCustomAvatar', v_clean <> '')::text
  );

  return jsonb_build_object(
    'id', v_row.id,
    'avatar', v_row.avatar_url
  );
end;
$$;

revoke all on function public.update_my_avatar(text) from public;
grant execute on function public.update_my_avatar(text) to authenticated;

-- Cập nhật sync_my_admin_login để trả về cả avatar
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
    'avatar', coalesce(v_row.avatar_url, ''),
    'mustChangePassword', v_row.must_change_password,
    'll', extract(epoch from v_row.last_login_at) * 1000
  );
end;
$$;

-- 4. Bảng yêu cầu Reset Data (đồng thuận 3/3 Admin, chống tạo trùng bằng partial unique index)
create table if not exists public.reset_requests (
  id uuid primary key default gen_random_uuid(),
  status text not null default 'pending' check (status in ('pending', 'completed', 'rejected', 'cancelled', 'expired', 'failed')),
  initiated_by smallint not null references public.admin_users(id),
  initiated_by_name text not null,
  initiated_by_email text not null,
  approvals jsonb not null default '[]'::jsonb,
  rejected_by jsonb,
  cancelled_by jsonb,
  rejected_reason text not null default '',
  result_summary jsonb,
  error_message text not null default '',
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '24 hours'),
  completed_at timestamptz
);

-- Đảm bảo ở mức DB: không thể có nhiều hơn 1 yêu cầu pending đồng thời
create unique index if not exists idx_reset_requests_single_pending
  on public.reset_requests ((1))
  where status = 'pending';

create index if not exists idx_reset_requests_created_at
  on public.reset_requests (created_at desc);

alter table public.reset_requests enable row level security;
alter table public.reset_requests force row level security;

drop policy if exists admin_read_reset_requests on public.reset_requests;
create policy admin_read_reset_requests on public.reset_requests
  for select to authenticated using (public.is_active_admin());

-- Helper chuyển đổi 1 bản ghi reset_requests sang JSON chuẩn frontend
create or replace function public.reset_request_to_json(r public.reset_requests)
returns jsonb
language sql
immutable
as $$
  select jsonb_build_object(
    'id', r.id::text,
    'status', r.status,
    'initiatedBy', r.initiated_by,
    'initiatedByName', r.initiated_by_name,
    'initiatedByEmail', r.initiated_by_email,
    'approvals', coalesce(r.approvals, '[]'::jsonb),
    'rejectedBy', r.rejected_by,
    'cancelledBy', r.cancelled_by,
    'rejectedReason', coalesce(r.rejected_reason, ''),
    'resultSummary', r.result_summary,
    'errorMessage', coalesce(r.error_message, ''),
    'createdAt', floor(extract(epoch from r.created_at) * 1000),
    'expiresAt', floor(extract(epoch from r.expires_at) * 1000),
    'completedAt', case when r.completed_at is null then null else floor(extract(epoch from r.completed_at) * 1000) end
  );
$$;

-- Lấy danh sách yêu cầu Reset (tự động hết hạn yêu cầu quá hạn)
create or replace function public.get_reset_requests()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_active_admin() then
    raise exception 'Truy cập bị từ chối: chỉ 3 admin được cấp quyền.';
  end if;

  update public.reset_requests
  set status = 'expired'
  where status = 'pending' and expires_at < now();

  return coalesce((
    select jsonb_agg(public.reset_request_to_json(r) order by r.created_at desc)
    from (select * from public.reset_requests order by created_at desc limit 10) r
  ), '[]'::jsonb);
end;
$$;

-- Khởi tạo yêu cầu Reset mới (Admin khởi tạo là xác nhận 1/3)
create or replace function public.create_reset_request(p_expires_hours integer default 24)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_adm public.admin_users%rowtype;
  v_req public.reset_requests%rowtype;
  v_hours integer := greatest(1, least(coalesce(p_expires_hours, 24), 72));
begin
  if not public.is_active_admin() then
    raise exception 'Truy cập bị từ chối: chỉ 3 admin được cấp quyền.';
  end if;

  select * into v_adm from public.admin_users where lower(email) = v_email and is_active = true;
  if not found then
    raise exception 'Không tìm thấy tài khoản quản trị hoạt động.';
  end if;

  -- Tự động hết hạn yêu cầu cũ nếu quá hạn
  update public.reset_requests
  set status = 'expired'
  where status = 'pending' and expires_at < now();

  if exists (select 1 from public.reset_requests where status = 'pending') then
    raise exception 'Đang có một yêu cầu Reset Data chờ xác nhận. Không thể tạo đồng thời nhiều yêu cầu.';
  end if;

  insert into public.reset_requests (
    status,
    initiated_by,
    initiated_by_name,
    initiated_by_email,
    approvals,
    expires_at
  )
  values (
    'pending',
    v_adm.id,
    v_adm.display_name,
    v_adm.email,
    jsonb_build_array(jsonb_build_object(
      'adminId', v_adm.id,
      'name', v_adm.display_name,
      'email', v_adm.email,
      'approvedAt', floor(extract(epoch from now()) * 1000)
    )),
    now() + make_interval(hours => v_hours)
  )
  returning * into v_req;

  insert into public.audit_logs (id, occurred_at, actor_name, actor_email, action, entity, prev_value, next_value)
  values (
    'RSTC' || floor(extract(epoch from now()) * 1000)::text,
    now(),
    v_adm.display_name,
    v_email,
    'Khởi tạo yêu cầu Reset Data (1/3)',
    v_req.id::text,
    null,
    jsonb_build_object('expiresAt', v_req.expires_at)::text
  );

  update public.sync_meta
  set version = version + 1, updated_at = now(), updated_by_email = v_email
  where id = 1;

  return public.reset_request_to_json(v_req);
end;
$$;

-- Hàm kiểm tra hóa đơn có thu tiền cọc (paid > 0) dùng trong PostgreSQL transaction
create or replace function public.invoice_has_deposit(
  p_status text,
  p_payments jsonb,
  p_refunds jsonb
)
returns boolean
language sql
immutable
as $$
  select
    p_status = 'saved'
    and coalesce((
      select sum(coalesce((p ->> 'a')::numeric, 0))
      from jsonb_array_elements(coalesce(p_payments, '[]'::jsonb)) p
      where p ->> 'st' = 'ok'
    ), 0) > 0
    and (
      coalesce((
        select sum(coalesce((p ->> 'a')::numeric, 0))
        from jsonb_array_elements(coalesce(p_payments, '[]'::jsonb)) p
        where p ->> 'st' = 'ok'
      ), 0)
      - coalesce((
        select sum(coalesce((r ->> 'a')::numeric, 0))
        from jsonb_array_elements(coalesce(p_refunds, '[]'::jsonb)) r
      ), 0)
    ) > 0;
$$;

-- Phản hồi yêu cầu Reset (approve / reject). Khi đủ 3/3 Admin khác nhau approve -> thực thi Reset nguyên tử trong transaction!
create or replace function public.respond_reset_request(
  p_request_id uuid,
  p_decision text,
  p_reason text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_adm public.admin_users%rowtype;
  v_req public.reset_requests%rowtype;
  v_approvals jsonb;
  v_unique_count integer;
  v_kept_inv integer := 0;
  v_del_inv integer := 0;
  v_del_prod integer := 0;
  v_del_mv integer := 0;
  v_del_cust integer := 0;
  v_kept_cust integer := 0;
  v_summary jsonb;
  v_names text;
begin
  if not public.is_active_admin() then
    raise exception 'Truy cập bị từ chối: chỉ 3 admin được cấp quyền.';
  end if;

  select * into v_adm from public.admin_users where lower(email) = v_email and is_active = true;
  if not found then
    raise exception 'Không tìm thấy tài khoản quản trị hoạt động.';
  end if;

  select * into v_req from public.reset_requests where id = p_request_id for update;
  if not found then
    raise exception 'Không tìm thấy yêu cầu Reset Data.';
  end if;

  if v_req.status = 'pending' and v_req.expires_at < now() then
    update public.reset_requests set status = 'expired' where id = v_req.id returning * into v_req;
    raise exception 'Yêu cầu Reset Data đã hết hạn hiệu lực.';
  end if;

  if v_req.status <> 'pending' then
    raise exception 'Yêu cầu Reset Data không còn ở trạng thái chờ xác nhận.';
  end if;

  if p_decision = 'reject' then
    update public.reset_requests
    set status = 'rejected',
        rejected_by = jsonb_build_object(
          'adminId', v_adm.id,
          'name', v_adm.display_name,
          'email', v_adm.email,
          'at', floor(extract(epoch from now()) * 1000)
        ),
        rejected_reason = coalesce(nullif(trim(p_reason), ''), 'Từ chối xác nhận')
    where id = v_req.id
    returning * into v_req;

    insert into public.audit_logs (id, occurred_at, actor_name, actor_email, action, entity, prev_value, next_value)
    values (
      'RSTR' || floor(extract(epoch from now()) * 1000)::text,
      now(), v_adm.display_name, v_email,
      'Từ chối yêu cầu Reset Data', v_req.id::text, null,
      jsonb_build_object('reason', v_req.rejected_reason)::text
    );

    update public.sync_meta set version = version + 1, updated_at = now(), updated_by_email = v_email where id = 1;
    return jsonb_build_object('executed', false, 'request', public.reset_request_to_json(v_req));
  end if;

  if p_decision <> 'approve' then
    raise exception 'Hành động không hợp lệ.';
  end if;

  -- Cấm Admin xác nhận 2 lần hoặc tự xác nhận thay Admin khác
  if exists (
    select 1
    from jsonb_array_elements(coalesce(v_req.approvals, '[]'::jsonb)) elem
    where (elem ->> 'adminId')::smallint = v_adm.id
  ) then
    raise exception 'Bạn đã xác nhận yêu cầu này rồi. Không thể tự xác nhận thay cho Admin khác.';
  end if;

  v_approvals := coalesce(v_req.approvals, '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
    'adminId', v_adm.id,
    'name', v_adm.display_name,
    'email', v_adm.email,
    'approvedAt', floor(extract(epoch from now()) * 1000)
  ));

  select count(distinct (elem ->> 'adminId')::smallint)
  into v_unique_count
  from jsonb_array_elements(v_approvals) elem;

  if v_unique_count < 3 then
    update public.reset_requests
    set approvals = v_approvals
    where id = v_req.id
    returning * into v_req;

    insert into public.audit_logs (id, occurred_at, actor_name, actor_email, action, entity, prev_value, next_value)
    values (
      'RSTA' || floor(extract(epoch from now()) * 1000)::text,
      now(), v_adm.display_name, v_email,
      format('Xác nhận yêu cầu Reset Data (%s/3)', v_unique_count), v_req.id::text, null, null
    );

    update public.sync_meta set version = version + 1, updated_at = now(), updated_by_email = v_email where id = 1;
    return jsonb_build_object('executed', false, 'request', public.reset_request_to_json(v_req));
  end if;

  -- ĐỦ 3/3 ADMIN XÁC NHẬN -> THỰC THI RESET NGUYÊN TỬ TRONG CÙNG TRANSACTION
  delete from public.invoices
  where not public.invoice_has_deposit(status, payments, refunds);
  get diagnostics v_del_inv = row_count;

  select count(*) into v_kept_inv from public.invoices;

  -- Xóa dữ liệu kho hàng & tồn kho cần làm mới
  delete from public.inventory_movements;
  get diagnostics v_del_mv = row_count;

  delete from public.products;
  get diagnostics v_del_prod = row_count;

  delete from public.pricing_history;

  -- Xóa dữ liệu vận hành tài chính cũ (giữ nguyên cấu trúc tài khoản quỹ, đặt số dư đầu kỳ về 0)
  delete from public.manual_transactions;
  delete from public.capital_entries;
  delete from public.profit_distributions;
  update public.cash_accounts set opening_balance = 0, updated_at = now();

  -- Giữ lại Khách lẻ (id = '1') và khách có hóa đơn đã thu cọc; xóa khách chưa có hóa đơn giữ lại
  delete from public.customers
  where id <> '1'
    and id not in (
      select distinct coalesce(customer_id, customer_snapshot ->> 'id')
      from public.invoices
      where coalesce(customer_id, customer_snapshot ->> 'id') is not null
    );
  get diagnostics v_del_cust = row_count;
  select count(*) into v_kept_cust from public.customers;

  select string_agg(elem ->> 'name', ', ') into v_names
  from jsonb_array_elements(v_approvals) elem;

  v_summary := jsonb_build_object(
    'keptInvoices', v_kept_inv,
    'deletedInvoices', v_del_inv,
    'clearedProducts', v_del_prod,
    'clearedMovements', v_del_mv,
    'keptCustomers', v_kept_cust,
    'deletedCustomers', v_del_cust,
    'executedAt', floor(extract(epoch from now()) * 1000),
    'approvedBy', v_approvals
  );

  update public.reset_requests
  set approvals = v_approvals,
      status = 'completed',
      completed_at = now(),
      result_summary = v_summary
  where id = v_req.id
  returning * into v_req;

  insert into public.audit_logs (id, occurred_at, actor_name, actor_email, action, entity, prev_value, next_value)
  values (
    'RSTX' || floor(extract(epoch from now()) * 1000)::text,
    now(), coalesce(v_names, v_adm.display_name), v_email,
    'Thực thi Reset toàn bộ dữ liệu (3/3 Admin xác nhận)', v_req.id::text, null, v_summary::text
  );

  update public.sync_meta set version = version + 1, updated_at = now(), updated_by_email = v_email where id = 1;

  return jsonb_build_object(
    'executed', true,
    'summary', v_summary,
    'request', public.reset_request_to_json(v_req)
  );
end;
$$;

-- Hủy yêu cầu Reset trước khi đủ 3 xác nhận
create or replace function public.cancel_reset_request(
  p_request_id uuid,
  p_reason text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_adm public.admin_users%rowtype;
  v_req public.reset_requests%rowtype;
begin
  if not public.is_active_admin() then
    raise exception 'Truy cập bị từ chối: chỉ 3 admin được cấp quyền.';
  end if;

  select * into v_adm from public.admin_users where lower(email) = v_email and is_active = true;
  select * into v_req from public.reset_requests where id = p_request_id for update;
  if not found or v_req.status <> 'pending' then
    raise exception 'Không có yêu cầu Reset nào đang chờ để hủy.';
  end if;

  update public.reset_requests
  set status = 'cancelled',
      cancelled_by = jsonb_build_object(
        'adminId', v_adm.id,
        'name', v_adm.display_name,
        'email', v_adm.email,
        'at', floor(extract(epoch from now()) * 1000)
      ),
      rejected_reason = coalesce(nullif(trim(p_reason), ''), 'Đã hủy trước khi đủ 3 xác nhận')
  where id = v_req.id
  returning * into v_req;

  insert into public.audit_logs (id, occurred_at, actor_name, actor_email, action, entity, prev_value, next_value)
  values (
    'RSTN' || floor(extract(epoch from now()) * 1000)::text,
    now(), v_adm.display_name, v_email,
    'Hủy yêu cầu Reset Data', v_req.id::text, null,
    jsonb_build_object('reason', v_req.rejected_reason)::text
  );

  update public.sync_meta set version = version + 1, updated_at = now(), updated_by_email = v_email where id = 1;
  return public.reset_request_to_json(v_req);
end;
$$;

-- Cập nhật load_workspace_snapshot để bao gồm `avatar` của từng admin và danh sách `resetRequests`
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

revoke all on function public.get_reset_requests() from public;
grant execute on function public.get_reset_requests() to authenticated;

revoke all on function public.create_reset_request(integer) from public;
grant execute on function public.create_reset_request(integer) to authenticated;

revoke all on function public.respond_reset_request(uuid, text, text) from public;
grant execute on function public.respond_reset_request(uuid, text, text) to authenticated;

revoke all on function public.cancel_reset_request(uuid, text) from public;
grant execute on function public.cancel_reset_request(uuid, text) to authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.reset_requests;
    exception when duplicate_object then
      null;
    end;
  end if;
end $$;
