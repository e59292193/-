-- ============================================================
-- 客户 / 供应商模块：档案、进货、应付账款
-- 与既有 deliveries / daily_entries 一样按 auth.uid() 隔离
-- ============================================================

-- ---------- 1. 档案表 ----------

create table if not exists public.customers (
  id          uuid primary key default gen_random_uuid(),
  shop_id     uuid not null references public.shops (id) on delete cascade,
  client_id   text not null check (char_length(client_id) between 1 and 64),
  name        text not null check (char_length(name) between 1 and 30),
  phone       text not null default '' check (char_length(phone) <= 30),
  address     text not null default '' check (char_length(address) <= 80),
  note        text not null default '' check (char_length(note) <= 160),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (shop_id, client_id),
  unique (shop_id, name)
);

create table if not exists public.suppliers (
  id          uuid primary key default gen_random_uuid(),
  shop_id     uuid not null references public.shops (id) on delete cascade,
  client_id   text not null check (char_length(client_id) between 1 and 64),
  name        text not null check (char_length(name) between 1 and 30),
  contact     text not null default '' check (char_length(contact) <= 30),
  phone       text not null default '' check (char_length(phone) <= 30),
  address     text not null default '' check (char_length(address) <= 80),
  note        text not null default '' check (char_length(note) <= 160),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (shop_id, client_id),
  unique (shop_id, name)
);

comment on table public.customers is '客户档案：与送货记录按客户名联动';
comment on table public.suppliers is '供应商档案：与进货记录按供应商名联动';

-- ---------- 2. 进货记录表 ----------

create table if not exists public.purchases (
  id          uuid primary key default gen_random_uuid(),
  shop_id     uuid not null references public.shops (id) on delete cascade,
  client_id   text not null check (char_length(client_id) between 1 and 64),
  day         date not null,
  supplier    text not null check (char_length(supplier) between 1 and 30),
  amount      numeric(12, 2) not null check (amount > 0),
  paid        boolean not null default false,
  pay_date    date,
  note        text not null default '' check (char_length(note) <= 120),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (shop_id, client_id),
  constraint purchases_pay_check check (paid = (pay_date is not null))
);

comment on table public.purchases is '进货记录：未付款自动汇总为应付账款';

create index if not exists purchases_shop_day_idx on public.purchases (shop_id, day desc);
create index if not exists purchases_shop_open_idx on public.purchases (shop_id, day) where not paid;
create index if not exists purchases_shop_pay_idx on public.purchases (shop_id, pay_date) where paid;

-- ---------- 3. 触发器 ----------

drop trigger if exists trg_customers_touch on public.customers;
create trigger trg_customers_touch before update on public.customers
  for each row execute function public.touch_updated_at();

drop trigger if exists trg_suppliers_touch on public.suppliers;
create trigger trg_suppliers_touch before update on public.suppliers
  for each row execute function public.touch_updated_at();

drop trigger if exists trg_purchases_touch on public.purchases;
create trigger trg_purchases_touch before update on public.purchases
  for each row execute function public.touch_updated_at();

-- ---------- 4. RLS 与权限 ----------

alter table public.customers enable row level security;
alter table public.suppliers enable row level security;
alter table public.purchases enable row level security;

drop policy if exists "customers_rw_own" on public.customers;
create policy "customers_rw_own" on public.customers
  for all to authenticated
  using (exists (select 1 from public.shops s where s.id = customers.shop_id and s.owner_id = (select auth.uid())))
  with check (exists (select 1 from public.shops s where s.id = customers.shop_id and s.owner_id = (select auth.uid())));

drop policy if exists "suppliers_rw_own" on public.suppliers;
create policy "suppliers_rw_own" on public.suppliers
  for all to authenticated
  using (exists (select 1 from public.shops s where s.id = suppliers.shop_id and s.owner_id = (select auth.uid())))
  with check (exists (select 1 from public.shops s where s.id = suppliers.shop_id and s.owner_id = (select auth.uid())));

drop policy if exists "purchases_rw_own" on public.purchases;
create policy "purchases_rw_own" on public.purchases
  for all to authenticated
  using (exists (select 1 from public.shops s where s.id = purchases.shop_id and s.owner_id = (select auth.uid())))
  with check (exists (select 1 from public.shops s where s.id = purchases.shop_id and s.owner_id = (select auth.uid())));

revoke all on public.customers, public.suppliers, public.purchases from public, anon;
grant select, insert, update, delete on public.customers, public.suppliers, public.purchases to authenticated;

-- ---------- 5. 替换 get_ledger：把客户 / 供应商 / 进货一并读出 ----------

create or replace function public.get_ledger()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid        uuid := auth.uid();
  v_shop       public.shops;
  v_daily      jsonb;
  v_deliveries jsonb;
  v_customers  jsonb;
  v_suppliers  jsonb;
  v_purchases  jsonb;
begin
  if v_uid is null then
    raise exception '请先登录' using errcode = '28000';
  end if;

  select * into v_shop from public.shops where owner_id = v_uid;
  if not found then
    insert into public.shops (owner_id) values (v_uid) returning * into v_shop;
  end if;

  select coalesce(jsonb_object_agg(
           to_char(d.day, 'YYYY-MM-DD'),
           jsonb_build_object(
             'store', d.store_amount,
             'other', d.other_amount,
             'note', d.note,
             'updatedAt', to_char(d.updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
           )
         ), '{}'::jsonb)
    into v_daily
    from public.daily_entries d where d.shop_id = v_shop.id;

  select coalesce(jsonb_agg(
           jsonb_build_object(
             'id', x.client_id,
             'date', to_char(x.day, 'YYYY-MM-DD'),
             'customer', x.customer,
             'amount', x.amount,
             'settled', x.settled,
             'settleDate', coalesce(to_char(x.settle_date, 'YYYY-MM-DD'), ''),
             'note', x.note,
             'createdAt', to_char(x.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
           ) order by x.day, x.created_at, x.client_id), '[]'::jsonb)
    into v_deliveries
    from public.deliveries x where x.shop_id = v_shop.id;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', c.client_id, 'name', c.name, 'phone', c.phone, 'address', c.address,
           'note', c.note, 'createdAt', to_char(c.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
         ) order by c.name), '[]'::jsonb)
    into v_customers
    from public.customers c where c.shop_id = v_shop.id;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', s.client_id, 'name', s.name, 'contact', s.contact, 'phone', s.phone,
           'address', s.address, 'note', s.note,
           'createdAt', to_char(s.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
         ) order by s.name), '[]'::jsonb)
    into v_suppliers
    from public.suppliers s where s.shop_id = v_shop.id;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', p.client_id,
           'date', to_char(p.day, 'YYYY-MM-DD'),
           'supplier', p.supplier,
           'amount', p.amount,
           'paid', p.paid,
           'payDate', coalesce(to_char(p.pay_date, 'YYYY-MM-DD'), ''),
           'note', p.note,
           'createdAt', to_char(p.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
         ) order by p.day, p.created_at, p.client_id), '[]'::jsonb)
    into v_purchases
    from public.purchases p where p.shop_id = v_shop.id;

  return jsonb_build_object(
    'shop', jsonb_build_object(
      'id', v_shop.id,
      'name', v_shop.name,
      'onboarded', v_shop.onboarded,
      'createdAt', to_char(v_shop.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      'updatedAt', to_char(v_shop.updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      'lastBackupAt', coalesce(to_char(v_shop.last_backup_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), '')
    ),
    'daily', v_daily,
    'deliveries', v_deliveries,
    'customers', v_customers,
    'suppliers', v_suppliers,
    'purchases', v_purchases
  );
end;
$$;

-- ---------- 6. 替换 sync_ledger：整本账本（含客户/供应商/进货）原子写入 ----------

drop function if exists public.sync_ledger(jsonb, jsonb, jsonb);

create or replace function public.sync_ledger(
  p_shop       jsonb,
  p_daily      jsonb,
  p_deliveries jsonb,
  p_customers  jsonb,
  p_suppliers  jsonb,
  p_purchases  jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid         uuid := auth.uid();
  v_shop_id     uuid;
  v_daily       jsonb := coalesce(p_daily, '{}'::jsonb);
  v_deliveries  jsonb := coalesce(p_deliveries, '[]'::jsonb);
  v_customers   jsonb := coalesce(p_customers, '[]'::jsonb);
  v_suppliers   jsonb := coalesce(p_suppliers, '[]'::jsonb);
  v_purchases   jsonb := coalesce(p_purchases, '[]'::jsonb);
  v_now         timestamptz := now();
  v_daily_cnt   integer := 0;
  v_deliv_cnt   integer := 0;
  v_cust_cnt    integer := 0;
  v_supp_cnt    integer := 0;
  v_purch_cnt   integer := 0;
begin
  if v_uid is null then
    raise exception '请先登录' using errcode = '28000';
  end if;
  if p_shop is not null and jsonb_typeof(p_shop) <> 'object' then
    raise exception '店铺信息格式不正确' using errcode = '22023';
  end if;
  if jsonb_typeof(v_daily) <> 'object' then
    raise exception '每日收入格式不正确' using errcode = '22023';
  end if;
  if jsonb_typeof(v_deliveries) <> 'array' or jsonb_typeof(v_customers) <> 'array'
     or jsonb_typeof(v_suppliers) <> 'array' or jsonb_typeof(v_purchases) <> 'array' then
    raise exception '账本列表格式不正确' using errcode = '22023';
  end if;
  if (select count(*) from jsonb_object_keys(v_daily)) > 2000
     or jsonb_array_length(v_deliveries) > 5000
     or jsonb_array_length(v_customers) > 2000
     or jsonb_array_length(v_suppliers) > 2000
     or jsonb_array_length(v_purchases) > 5000 then
    raise exception '账本条数超出上限' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(v_deliveries) e group by (e ->> 'id') having count(*) > 1)
     or exists (select 1 from jsonb_array_elements(v_customers) e group by (e ->> 'id') having count(*) > 1)
     or exists (select 1 from jsonb_array_elements(v_suppliers) e group by (e ->> 'id') having count(*) > 1)
     or exists (select 1 from jsonb_array_elements(v_purchases) e group by (e ->> 'id') having count(*) > 1) then
    raise exception '记录编号重复' using errcode = '22023';
  end if;

  insert into public.shops (owner_id, name, onboarded, last_backup_at, updated_at)
  values (
    v_uid,
    left(coalesce(nullif(trim(p_shop ->> 'name'), ''), '我家超市'), 20),
    coalesce((p_shop ->> 'onboarded')::boolean, false),
    nullif(p_shop ->> 'lastBackupAt', '')::timestamptz,
    v_now
  )
  on conflict (owner_id) do update
    set name = excluded.name, onboarded = excluded.onboarded,
        last_backup_at = excluded.last_backup_at, updated_at = v_now
  returning id into v_shop_id;

  delete from public.daily_entries where shop_id = v_shop_id;
  insert into public.daily_entries (shop_id, day, store_amount, other_amount, note, updated_at)
  select v_shop_id, (kv.key)::date,
         round(greatest(coalesce((kv.value ->> 'store')::numeric, 0), 0), 2),
         round(greatest(coalesce((kv.value ->> 'other')::numeric, 0), 0), 2),
         left(coalesce(kv.value ->> 'note', ''), 120),
         coalesce(nullif(kv.value ->> 'updatedAt', '')::timestamptz, v_now)
    from jsonb_each(v_daily) as kv(key, value)
   where coalesce((kv.value ->> 'store')::numeric, 0) > 0
      or coalesce((kv.value ->> 'other')::numeric, 0) > 0
      or coalesce(trim(kv.value ->> 'note'), '') <> '';
  get diagnostics v_daily_cnt = row_count;

  delete from public.deliveries where shop_id = v_shop_id;
  insert into public.deliveries (shop_id, client_id, day, customer, amount, settled, settle_date, note, created_at, updated_at)
  select v_shop_id, left(item ->> 'id', 64), (item ->> 'date')::date,
         left(trim(item ->> 'customer'), 30), round((item ->> 'amount')::numeric, 2),
         coalesce((item ->> 'settled')::boolean, false),
         case when coalesce((item ->> 'settled')::boolean, false)
              then coalesce(nullif(item ->> 'settleDate', '')::date, (item ->> 'date')::date) else null end,
         left(coalesce(item ->> 'note', ''), 120),
         coalesce(nullif(item ->> 'createdAt', '')::timestamptz, v_now), v_now
    from jsonb_array_elements(v_deliveries) as item
   where coalesce(trim(item ->> 'customer'), '') <> ''
     and coalesce((item ->> 'amount')::numeric, 0) > 0;
  get diagnostics v_deliv_cnt = row_count;

  delete from public.customers where shop_id = v_shop_id;
  insert into public.customers (shop_id, client_id, name, phone, address, note, created_at, updated_at)
  select v_shop_id, left(item ->> 'id', 64), left(trim(item ->> 'name'), 30),
         left(coalesce(item ->> 'phone', ''), 30), left(coalesce(item ->> 'address', ''), 80),
         left(coalesce(item ->> 'note', ''), 160),
         coalesce(nullif(item ->> 'createdAt', '')::timestamptz, v_now), v_now
    from jsonb_array_elements(v_customers) as item
   where coalesce(trim(item ->> 'name'), '') <> '';
  get diagnostics v_cust_cnt = row_count;

  delete from public.suppliers where shop_id = v_shop_id;
  insert into public.suppliers (shop_id, client_id, name, contact, phone, address, note, created_at, updated_at)
  select v_shop_id, left(item ->> 'id', 64), left(trim(item ->> 'name'), 30),
         left(coalesce(item ->> 'contact', ''), 30), left(coalesce(item ->> 'phone', ''), 30),
         left(coalesce(item ->> 'address', ''), 80), left(coalesce(item ->> 'note', ''), 160),
         coalesce(nullif(item ->> 'createdAt', '')::timestamptz, v_now), v_now
    from jsonb_array_elements(v_suppliers) as item
   where coalesce(trim(item ->> 'name'), '') <> '';
  get diagnostics v_supp_cnt = row_count;

  delete from public.purchases where shop_id = v_shop_id;
  insert into public.purchases (shop_id, client_id, day, supplier, amount, paid, pay_date, note, created_at, updated_at)
  select v_shop_id, left(item ->> 'id', 64), (item ->> 'date')::date,
         left(trim(item ->> 'supplier'), 30), round((item ->> 'amount')::numeric, 2),
         coalesce((item ->> 'paid')::boolean, false),
         case when coalesce((item ->> 'paid')::boolean, false)
              then coalesce(nullif(item ->> 'payDate', '')::date, (item ->> 'date')::date) else null end,
         left(coalesce(item ->> 'note', ''), 120),
         coalesce(nullif(item ->> 'createdAt', '')::timestamptz, v_now), v_now
    from jsonb_array_elements(v_purchases) as item
   where coalesce(trim(item ->> 'supplier'), '') <> ''
     and coalesce((item ->> 'amount')::numeric, 0) > 0;
  get diagnostics v_purch_cnt = row_count;

  return jsonb_build_object(
    'shopId', v_shop_id,
    'dailyCount', v_daily_cnt,
    'deliveryCount', v_deliv_cnt,
    'customerCount', v_cust_cnt,
    'supplierCount', v_supp_cnt,
    'purchaseCount', v_purch_cnt,
    'syncedAt', to_char(v_now at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  );
end;
$$;

revoke all on function public.sync_ledger(jsonb, jsonb, jsonb, jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.sync_ledger(jsonb, jsonb, jsonb, jsonb, jsonb, jsonb) to authenticated;
