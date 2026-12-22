-- ============================================================
-- 进货记录增加货品明细 items（jsonb 数组）
-- 每项：{ "name": "大米", "qty": 10, "unit": "袋", "price": 50 }
-- 兼容旧客户端：不传 items 时按空数组写入；get_ledger 返回 items
-- ============================================================

alter table public.purchases add column if not exists items jsonb not null default '[]'::jsonb;
comment on column public.purchases.items is '货品明细：[{name, qty, unit, price}]，单价为每单位价格';

-- ---------- 替换 get_ledger：进货记录带上 items ----------

-- ============================================================
-- 门店收入拆分为现金 / 微信收款 / 支付宝收款
-- store_amount 继续保存三者合计，原有统计口径不变
-- ============================================================

alter table public.daily_entries add column if not exists cash_amount numeric(12, 2) not null default 0;
alter table public.daily_entries add column if not exists wechat_amount numeric(12, 2) not null default 0;
alter table public.daily_entries add column if not exists alipay_amount numeric(12, 2) not null default 0;

comment on column public.daily_entries.cash_amount is '现金收款';
comment on column public.daily_entries.wechat_amount is '微信收款';
comment on column public.daily_entries.alipay_amount is '支付宝收款';

-- 历史数据：原来只有一个门店收入，全部归到现金
update public.daily_entries
   set cash_amount = store_amount
 where store_amount > 0
   and cash_amount = 0
   and wechat_amount = 0
   and alipay_amount = 0;

-- ---------- 替换 get_ledger：每日收入带上三种收款方式 ----------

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
             'cash', d.cash_amount,
             'wechat', d.wechat_amount,
             'alipay', d.alipay_amount,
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
           'items', coalesce(p.items, '[]'::jsonb),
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

-- ---------- 替换 sync_ledger：兼容旧 store 字段，写入三种收款方式 ----------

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

  -- 每日收入：旧备份只有 store 时归到现金；新数据以三种方式之和为准
  delete from public.daily_entries where shop_id = v_shop_id;

  with parsed as (
    select kv.key,
           greatest(coalesce((kv.value ->> 'cash')::numeric, 0), 0) as cash,
           greatest(coalesce((kv.value ->> 'wechat')::numeric, 0), 0) as wechat,
           greatest(coalesce((kv.value ->> 'alipay')::numeric, 0), 0) as alipay,
           greatest(coalesce((kv.value ->> 'store')::numeric, 0), 0) as store,
           left(coalesce(kv.value ->> 'note', ''), 120) as note,
           coalesce(nullif(kv.value ->> 'updatedAt', '')::timestamptz, v_now) as updated_at
      from jsonb_each(v_daily) as kv(key, value)
  ), split as (
    select *, case when cash + wechat + alipay = 0 then store else 0 end as legacy
      from parsed
  )
  insert into public.daily_entries (shop_id, day, cash_amount, wechat_amount, alipay_amount, store_amount, note, updated_at)
  select v_shop_id, (key)::date,
         round(cash + legacy, 2), round(wechat, 2), round(alipay, 2),
         round(cash + wechat + alipay + legacy, 2),
         note, updated_at
    from split
   where cash + wechat + alipay + legacy > 0 or coalesce(trim(note), '') <> '';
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
  insert into public.purchases (shop_id, client_id, day, supplier, amount, paid, pay_date, note, items, created_at, updated_at)
  select v_shop_id, left(item ->> 'id', 64), (item ->> 'date')::date,
         left(trim(item ->> 'supplier'), 30), round((item ->> 'amount')::numeric, 2),
         coalesce((item ->> 'paid')::boolean, false),
         case when coalesce((item ->> 'paid')::boolean, false)
              then coalesce(nullif(item ->> 'payDate', '')::date, (item ->> 'date')::date) else null end,
         left(coalesce(item ->> 'note', ''), 120),
         case when jsonb_typeof(item -> 'items') = 'array' then item -> 'items' else '[]'::jsonb end,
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
