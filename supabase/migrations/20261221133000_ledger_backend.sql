-- ============================================================
-- 我家超市账本 · 云端后端
-- 表：shops（每个账号一间店） / daily_entries（每日收入） / deliveries（送货记录）
-- 安全：全部开启 RLS，按登录账号隔离；读写统一走 get_ledger / sync_ledger 两个 RPC
-- 口径与前端 assets/js/store.js 保持一致：
--   · 当日收入 = 门店收入 + 其他收入 + 外送收款（结清日期为当天的已结清送货）
--   · 未收欠款 = 未结清送货金额合计
-- ============================================================

-- ---------- 1. 表结构 ----------

create table if not exists public.shops (
  id             uuid primary key default gen_random_uuid(),
  owner_id       uuid not null unique references auth.users (id) on delete cascade,
  name           text not null default '我家超市' check (char_length(name) between 1 and 20),
  onboarded      boolean not null default false,
  last_backup_at timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

comment on table public.shops is '每家超市/每个登录账号一条店铺设置';

create table if not exists public.daily_entries (
  id           uuid primary key default gen_random_uuid(),
  shop_id      uuid not null references public.shops (id) on delete cascade,
  day          date not null,
  store_amount numeric(12, 2) not null default 0 check (store_amount >= 0),
  other_amount numeric(12, 2) not null default 0 check (other_amount >= 0),
  note         text not null default '' check (char_length(note) <= 120),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (shop_id, day)
);

comment on table public.daily_entries is '每日手动填写的门店收入 / 其他收入 / 备注，一天一条';

create table if not exists public.deliveries (
  id          uuid primary key default gen_random_uuid(),
  shop_id     uuid not null references public.shops (id) on delete cascade,
  client_id   text not null check (char_length(client_id) between 1 and 64),
  day         date not null,
  customer    text not null check (char_length(customer) between 1 and 30),
  amount      numeric(12, 2) not null check (amount > 0),
  settled     boolean not null default false,
  settle_date date,
  note        text not null default '' check (char_length(note) <= 120),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (shop_id, client_id),
  constraint deliveries_settle_check check (settled = (settle_date is not null))
);

comment on table public.deliveries is '送货记录：client_id 沿用前端生成的记录编号';
comment on column public.deliveries.day is '送货日期';
comment on column public.deliveries.settle_date is '结清日期，未结清时必须为空';

create index if not exists deliveries_shop_day_idx on public.deliveries (shop_id, day desc);
create index if not exists deliveries_shop_open_idx on public.deliveries (shop_id, day) where not settled;
create index if not exists deliveries_shop_settle_idx on public.deliveries (shop_id, settle_date) where settled;
create index if not exists daily_entries_shop_day_idx on public.daily_entries (shop_id, day desc);

-- ---------- 2. updated_at 触发器 ----------

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_daily_entries_touch on public.daily_entries;
create trigger trg_daily_entries_touch
  before update on public.daily_entries
  for each row execute function public.touch_updated_at();

drop trigger if exists trg_deliveries_touch on public.deliveries;
create trigger trg_deliveries_touch
  before update on public.deliveries
  for each row execute function public.touch_updated_at();

-- ---------- 3. 行级安全（RLS） ----------

alter table public.shops enable row level security;
alter table public.daily_entries enable row level security;
alter table public.deliveries enable row level security;

drop policy if exists "shops_select_own" on public.shops;
create policy "shops_select_own" on public.shops
  for select to authenticated
  using (owner_id = (select auth.uid()));

drop policy if exists "shops_insert_own" on public.shops;
create policy "shops_insert_own" on public.shops
  for insert to authenticated
  with check (owner_id = (select auth.uid()));

drop policy if exists "shops_update_own" on public.shops;
create policy "shops_update_own" on public.shops
  for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

drop policy if exists "shops_delete_own" on public.shops;
create policy "shops_delete_own" on public.shops
  for delete to authenticated
  using (owner_id = (select auth.uid()));

drop policy if exists "daily_entries_rw_own" on public.daily_entries;
create policy "daily_entries_rw_own" on public.daily_entries
  for all to authenticated
  using (exists (
    select 1 from public.shops s
    where s.id = daily_entries.shop_id and s.owner_id = (select auth.uid())
  ))
  with check (exists (
    select 1 from public.shops s
    where s.id = daily_entries.shop_id and s.owner_id = (select auth.uid())
  ));

drop policy if exists "deliveries_rw_own" on public.deliveries;
create policy "deliveries_rw_own" on public.deliveries
  for all to authenticated
  using (exists (
    select 1 from public.shops s
    where s.id = deliveries.shop_id and s.owner_id = (select auth.uid())
  ))
  with check (exists (
    select 1 from public.shops s
    where s.id = deliveries.shop_id and s.owner_id = (select auth.uid())
  ));

-- ---------- 4. 表权限（只给登录用户，匿名角色一律拒绝） ----------

revoke all on public.shops, public.daily_entries, public.deliveries from anon;
revoke all on public.shops, public.daily_entries, public.deliveries from public;
grant select, insert, update, delete on public.shops, public.daily_entries, public.deliveries to authenticated;

-- ---------- 5. RPC：读取整本账本 ----------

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
    from public.daily_entries d
   where d.shop_id = v_shop.id;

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
           ) order by x.day, x.created_at, x.client_id
         ), '[]'::jsonb)
    into v_deliveries
    from public.deliveries x
   where x.shop_id = v_shop.id;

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
    'deliveries', v_deliveries
  );
end;
$$;

comment on function public.get_ledger() is '读取当前登录账号的整本账本；首次调用会自动建店';

-- ---------- 6. RPC：整本账本原子同步（覆盖写） ----------

create or replace function public.sync_ledger(
  p_shop       jsonb,
  p_daily      jsonb,
  p_deliveries jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid        uuid := auth.uid();
  v_shop_id    uuid;
  v_daily      jsonb := coalesce(p_daily, '{}'::jsonb);
  v_deliveries jsonb := coalesce(p_deliveries, '[]'::jsonb);
  v_now        timestamptz := now();
  v_daily_cnt  integer := 0;
  v_deliv_cnt  integer := 0;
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
  if jsonb_typeof(v_deliveries) <> 'array' then
    raise exception '送货记录格式不正确' using errcode = '22023';
  end if;
  if (select count(*) from jsonb_object_keys(v_daily)) > 2000 then
    raise exception '每日收入最多保存 2000 天' using errcode = '22023';
  end if;
  if jsonb_array_length(v_deliveries) > 5000 then
    raise exception '送货记录最多保存 5000 条' using errcode = '22023';
  end if;
  if exists (
    select 1
      from jsonb_array_elements(v_deliveries) e
     group by (e ->> 'id')
    having count(*) > 1
  ) then
    raise exception '送货记录编号重复' using errcode = '22023';
  end if;

  -- 店铺信息（首次写入时创建）
  insert into public.shops (owner_id, name, onboarded, last_backup_at, updated_at)
  values (
    v_uid,
    left(coalesce(nullif(trim(p_shop ->> 'name'), ''), '我家超市'), 20),
    coalesce((p_shop ->> 'onboarded')::boolean, false),
    nullif(p_shop ->> 'lastBackupAt', '')::timestamptz,
    v_now
  )
  on conflict (owner_id) do update
    set name           = excluded.name,
        onboarded      = excluded.onboarded,
        last_backup_at = excluded.last_backup_at,
        updated_at     = v_now
  returning id into v_shop_id;

  -- 每日收入：整表覆盖（与本地账本完全一致）
  delete from public.daily_entries where shop_id = v_shop_id;

  insert into public.daily_entries (shop_id, day, store_amount, other_amount, note, updated_at)
  select v_shop_id,
         (kv.key)::date,
         round(greatest(coalesce((kv.value ->> 'store')::numeric, 0), 0), 2),
         round(greatest(coalesce((kv.value ->> 'other')::numeric, 0), 0), 2),
         left(coalesce(kv.value ->> 'note', ''), 120),
         coalesce(nullif(kv.value ->> 'updatedAt', '')::timestamptz, v_now)
    from jsonb_each(v_daily) as kv(key, value)
   where coalesce((kv.value ->> 'store')::numeric, 0) > 0
      or coalesce((kv.value ->> 'other')::numeric, 0) > 0
      or coalesce(trim(kv.value ->> 'note'), '') <> '';
  get diagnostics v_daily_cnt = row_count;

  -- 送货记录：整表覆盖
  delete from public.deliveries where shop_id = v_shop_id;

  insert into public.deliveries (shop_id, client_id, day, customer, amount, settled, settle_date, note, created_at, updated_at)
  select v_shop_id,
         left(item ->> 'id', 64),
         (item ->> 'date')::date,
         left(trim(item ->> 'customer'), 30),
         round((item ->> 'amount')::numeric, 2),
         coalesce((item ->> 'settled')::boolean, false),
         case when coalesce((item ->> 'settled')::boolean, false)
              then coalesce(nullif(item ->> 'settleDate', '')::date, (item ->> 'date')::date)
              else null end,
         left(coalesce(item ->> 'note', ''), 120),
         coalesce(nullif(item ->> 'createdAt', '')::timestamptz, v_now),
         v_now
    from jsonb_array_elements(v_deliveries) as item
   where coalesce(trim(item ->> 'customer'), '') <> ''
     and coalesce((item ->> 'amount')::numeric, 0) > 0;
  get diagnostics v_deliv_cnt = row_count;

  return jsonb_build_object(
    'shopId', v_shop_id,
    'dailyCount', v_daily_cnt,
    'deliveryCount', v_deliv_cnt,
    'syncedAt', to_char(v_now at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  );
end;
$$;

comment on function public.sync_ledger(jsonb, jsonb, jsonb) is '把本地整本账本原子写入云端（只作用于当前登录账号自己的店）';

-- ---------- 7. 函数权限 ----------

revoke all on function public.get_ledger() from public, anon;
revoke all on function public.sync_ledger(jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.get_ledger() to authenticated;
grant execute on function public.sync_ledger(jsonb, jsonb, jsonb) to authenticated;
