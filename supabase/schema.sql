-- ============================================================================
-- Girlish Marine TCG Storefront - Supabase PostgreSQL Schema
-- Features:
--   1. Phone + Password customer accounts (RM 0 SMS OTP cost)
--   2. One-click Storewide % Discount (global_discount_percent) enforced server-side
--   3. Atomic Stock Locking (SELECT ... FOR UPDATE) on order creation
--   4. Admin order editing (auto stock delta reconciliation) & cancel stock release
--   5. Strict Row Level Security (RLS) with zero multiple-permissive policy overlap
-- ============================================================================

create extension if not exists pgcrypto;

-- 1. User Profiles (linked to auth.users; phone stored in normalized digits e.g. 601169567098)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  phone text unique not null,
  display_name text not null default '',
  default_address text not null default '',
  role text not null default 'customer' check (role in ('customer', 'admin')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. Store Settings (single row id = 1)
create table if not exists public.store_settings (
  id integer primary key default 1 check (id = 1),
  store_name text not null default 'Girlish Marine TCG',
  store_tagline text not null default 'DIY Custom Anime TCG Cards & Accessories · Instant Stock Lock · WhatsApp Checkout',
  whatsapp_number text not null default '601169567098',
  payment_instructions text not null default 'Your stock is now reserved! Tap the green WhatsApp button below to send us your order code. We will confirm final shipping and share our DuitNow QR / Bank Transfer details. Orders ship within 1–2 working days after payment.',
  payment_qr_url text not null default '',
  discord_url text not null default 'https://discord.com/invite/mxafEUbUhd',
  hold_hours integer not null default 24 check (hold_hours between 1 and 168),
  default_shipping_myr numeric(10,2) not null default 6.00 check (default_shipping_myr >= 0),
  free_shipping_threshold_myr numeric(10,2) not null default 150.00 check (free_shipping_threshold_myr >= 0),
  global_discount_percent numeric(5,2) not null default 0 check (global_discount_percent >= 0 and global_discount_percent <= 90),
  sale_banner_text text not null default '',
  updated_at timestamptz not null default now()
);

insert into public.store_settings (id) values (1) on conflict (id) do nothing;

-- 3. Products & Variants
create table if not exists public.products (
  id text primary key,
  parent_sku text not null default '',
  code text not null default '',
  name text not null,
  description text not null default '',
  category text not null default 'Collectibles & Others',
  tags text[] not null default '{}',
  is_nsfw boolean not null default false,
  cover_image text not null default '',
  images text[] not null default '{}',
  variation_label text not null default '',
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.product_variants (
  id text primary key,
  product_id text not null references public.products(id) on delete cascade,
  name text not null default 'Standard',
  sku text not null default '',
  price_myr numeric(10,2) not null check (price_myr >= 0),
  price_sg numeric(10,2) not null default 0 check (price_sg >= 0),
  stock integer not null default 0 check (stock >= 0),
  weight_kg numeric(10,3) not null default 0.05 check (weight_kg >= 0),
  image text not null default '',
  updated_at timestamptz not null default now()
);

create index if not exists idx_products_category on public.products (category);
create index if not exists idx_products_active_sort on public.products (is_active, sort_order);
create index if not exists idx_variants_product on public.product_variants (product_id);
create index if not exists idx_variants_stock on public.product_variants (stock);

-- 4. Orders & Order Items
create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  order_code text unique not null,
  user_id uuid references public.profiles(id) on delete set null,
  customer_name text not null,
  customer_phone text not null,
  shipping_address text not null,
  customer_note text not null default '',
  status text not null default 'pending_payment'
    check (status in ('pending_payment', 'paid', 'shipped', 'completed', 'cancelled')),
  subtotal_myr numeric(10,2) not null default 0 check (subtotal_myr >= 0),
  shipping_fee_myr numeric(10,2) not null default 0 check (shipping_fee_myr >= 0),
  discount_myr numeric(10,2) not null default 0 check (discount_myr >= 0),
  total_myr numeric(10,2) not null default 0 check (total_myr >= 0),
  courier text not null default '',
  tracking_number text not null default '',
  admin_note text not null default '',
  stock_locked boolean not null default true,
  hold_expires_at timestamptz not null default (now() + interval '24 hours'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  product_id text references public.products(id) on delete set null,
  variant_id text references public.product_variants(id) on delete set null,
  product_name text not null,
  variant_name text not null default 'Standard',
  sku text not null default '',
  image text not null default '',
  unit_price_myr numeric(10,2) not null check (unit_price_myr >= 0),
  qty integer not null check (qty > 0),
  line_total_myr numeric(10,2) not null check (line_total_myr >= 0)
);

create index if not exists idx_orders_user on public.orders (user_id, created_at desc);
create index if not exists idx_orders_status on public.orders (status, created_at desc);
create index if not exists idx_order_items_order on public.order_items (order_id);
create index if not exists idx_order_items_product on public.order_items (product_id);
create index if not exists idx_order_items_variant on public.order_items (variant_id);

-- 5. Helper Functions & Triggers
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and role = 'admin'
  );
$$;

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

drop trigger if exists trg_profiles_updated on public.profiles;
create trigger trg_profiles_updated before update on public.profiles
for each row execute function public.touch_updated_at();

drop trigger if exists trg_products_updated on public.products;
create trigger trg_products_updated before update on public.products
for each row execute function public.touch_updated_at();

drop trigger if exists trg_variants_updated on public.product_variants;
create trigger trg_variants_updated before update on public.product_variants
for each row execute function public.touch_updated_at();

drop trigger if exists trg_orders_updated on public.orders;
create trigger trg_orders_updated before update on public.orders
for each row execute function public.touch_updated_at();

-- Prevent customers from self-promoting role to admin
create or replace function public.guard_profile_role()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.role is distinct from old.role and not public.is_admin() then
    raise exception 'Permission denied: cannot modify role';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_profile_role on public.profiles;
create trigger trg_guard_profile_role before update on public.profiles
for each row execute function public.guard_profile_role();

-- Auto-create profile when a user registers with phone + password
-- Auto-grants admin role if phone matches store_settings.whatsapp_number
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_phone text;
  v_name text;
  v_owner_phone text;
  v_role text := 'customer';
begin
  v_phone := coalesce(
    nullif(trim(new.raw_user_meta_data->>'phone'), ''),
    split_part(coalesce(new.email, ''), '@', 1)
  );
  v_name := coalesce(nullif(trim(new.raw_user_meta_data->>'display_name'), ''), '');

  select whatsapp_number into v_owner_phone from public.store_settings where id = 1;
  if v_owner_phone is not null and v_phone = v_owner_phone then
    v_role := 'admin';
  end if;

  insert into public.profiles (id, phone, display_name, role)
  values (new.id, v_phone, v_name, v_role)
  on conflict (id) do update
    set phone = excluded.phone,
        display_name = case when public.profiles.display_name = '' then excluded.display_name else public.profiles.display_name end;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ============================================================================
-- 6. Atomic Stock Locking & Admin Order Management RPCs
-- ============================================================================

create or replace function public.create_order_and_lock_stock(
  p_customer_name text,
  p_customer_phone text,
  p_shipping_address text,
  p_customer_note text,
  p_items jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_settings public.store_settings%rowtype;
  v_order_id uuid;
  v_order_code text;
  v_subtotal numeric(10,2) := 0;
  v_shipping numeric(10,2) := 0;
  v_total numeric(10,2) := 0;
  v_discount_pct numeric(5,2) := 0;
  v_unit_price numeric(10,2) := 0;
  v_hold_expires timestamptz;
  v_item record;
  v_var record;
begin
  if v_user_id is null then
    raise exception 'Please sign in with your phone number before placing an order.';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Your cart is empty.';
  end if;

  if trim(coalesce(p_customer_name, '')) = '' or trim(coalesce(p_customer_phone, '')) = '' or trim(coalesce(p_shipping_address, '')) = '' then
    raise exception 'Please fill in recipient name, WhatsApp phone number, and shipping address.';
  end if;

  select * into v_settings from public.store_settings where id = 1;
  v_hold_expires := now() + make_interval(hours => coalesce(v_settings.hold_hours, 24));
  v_discount_pct := least(90, greatest(0, coalesce(v_settings.global_discount_percent, 0)));

  v_order_code := 'ORD-' || to_char(now() at time zone 'Asia/Kuala_Lumpur', 'YYMMDD') || '-' || upper(substring(replace(gen_random_uuid()::text, '-', ''), 1, 4));

  insert into public.orders (
    order_code, user_id, customer_name, customer_phone, shipping_address,
    customer_note, status, stock_locked, hold_expires_at
  )
  values (
    v_order_code, v_user_id, trim(p_customer_name), trim(p_customer_phone), trim(p_shipping_address),
    trim(coalesce(p_customer_note, '')), 'pending_payment', true, v_hold_expires
  )
  returning id into v_order_id;

  -- Lock variants in deterministic variant_id order to prevent deadlocks
  for v_item in
    select
      elem->>'variant_id' as variant_id,
      sum((elem->>'qty')::integer) as qty
    from jsonb_array_elements(p_items) as elem
    group by elem->>'variant_id'
    order by elem->>'variant_id'
  loop
    if v_item.qty is null or v_item.qty <= 0 then
      raise exception 'Quantity must be greater than 0.';
    end if;

    select
      pv.id, pv.product_id, pv.name as variant_name, pv.sku, pv.price_myr, pv.stock, pv.image as variant_image,
      p.name as product_name, p.cover_image, p.is_active
    into v_var
    from public.product_variants pv
    join public.products p on p.id = pv.product_id
    where pv.id = v_item.variant_id
    for update of pv;

    if not found or not v_var.is_active then
      raise exception 'An item in your cart is no longer available (%).', v_item.variant_id;
    end if;

    if v_var.stock < v_item.qty then
      raise exception 'Insufficient stock for "%" (%): only % left.',
        v_var.product_name, v_var.variant_name, v_var.stock;
    end if;

    -- Apply authoritative storewide % discount
    v_unit_price := round(v_var.price_myr * (100.0 - v_discount_pct) / 100.0, 2);

    update public.product_variants
    set stock = stock - v_item.qty
    where id = v_var.id;

    insert into public.order_items (
      order_id, product_id, variant_id, product_name, variant_name,
      sku, image, unit_price_myr, qty, line_total_myr
    )
    values (
      v_order_id,
      v_var.product_id,
      v_var.id,
      v_var.product_name,
      v_var.variant_name,
      v_var.sku,
      coalesce(nullif(v_var.variant_image, ''), v_var.cover_image),
      v_unit_price,
      v_item.qty,
      round(v_unit_price * v_item.qty, 2)
    );

    v_subtotal := v_subtotal + round(v_unit_price * v_item.qty, 2);
  end loop;

  if coalesce(v_settings.free_shipping_threshold_myr, 0) > 0 and v_subtotal >= v_settings.free_shipping_threshold_myr then
    v_shipping := 0;
  else
    v_shipping := coalesce(v_settings.default_shipping_myr, 6.00);
  end if;
  v_total := round(v_subtotal + v_shipping, 2);

  update public.orders
  set subtotal_myr = v_subtotal,
      shipping_fee_myr = v_shipping,
      total_myr = v_total,
      admin_note = case when v_discount_pct > 0 then '[Storewide Sale -' || trim(trailing '.' from trim(trailing '0' from v_discount_pct::text)) || '% applied]' else '' end
  where id = v_order_id;

  update public.profiles
  set display_name = trim(p_customer_name),
      default_address = trim(p_shipping_address)
  where id = v_user_id;

  return (
    select jsonb_build_object(
      'id', o.id,
      'order_code', o.order_code,
      'status', o.status,
      'subtotal_myr', o.subtotal_myr,
      'shipping_fee_myr', o.shipping_fee_myr,
      'discount_myr', o.discount_myr,
      'total_myr', o.total_myr,
      'hold_expires_at', o.hold_expires_at,
      'created_at', o.created_at
    )
    from public.orders o
    where o.id = v_order_id
  );
end;
$$;

create or replace function public.admin_cancel_order_release_stock(
  p_order_id uuid,
  p_reason text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders%rowtype;
  v_item record;
begin
  if not public.is_admin() then
    raise exception 'Permission denied: admin only';
  end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'Order not found';
  end if;

  if v_order.stock_locked then
    for v_item in
      select variant_id, qty from public.order_items where order_id = p_order_id and variant_id is not null
    loop
      update public.product_variants
      set stock = stock + v_item.qty
      where id = v_item.variant_id;
    end loop;
  end if;

  update public.orders
  set status = 'cancelled',
      stock_locked = false,
      admin_note = case
        when trim(coalesce(p_reason, '')) <> '' then
          trim(concat_ws(E'\n', nullif(admin_note, ''), '[Cancelled] ' || trim(p_reason)))
        else admin_note
      end
  where id = p_order_id;

  return jsonb_build_object('ok', true, 'order_id', p_order_id, 'status', 'cancelled', 'released_stock', v_order.stock_locked);
end;
$$;

create or replace function public.admin_update_order(
  p_order_id uuid,
  p_status text,
  p_shipping_fee_myr numeric,
  p_discount_myr numeric,
  p_courier text,
  p_tracking_number text,
  p_admin_note text,
  p_shipping_address text,
  p_items jsonb default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders%rowtype;
  v_subtotal numeric(10,2);
  v_total numeric(10,2);
  v_old_item record;
  v_new_item record;
  v_delta integer;
  v_cur_stock integer;
begin
  if not public.is_admin() then
    raise exception 'Permission denied: admin only';
  end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'Order not found';
  end if;

  if p_status = 'cancelled' and v_order.status <> 'cancelled' then
    perform public.admin_cancel_order_release_stock(p_order_id, '');
    update public.orders
    set admin_note = coalesce(p_admin_note, admin_note)
    where id = p_order_id;
    return jsonb_build_object('ok', true, 'order_id', p_order_id, 'status', 'cancelled');
  end if;

  if v_order.status = 'cancelled' and p_status <> 'cancelled' and not v_order.stock_locked then
    for v_old_item in
      select oi.variant_id, oi.qty, oi.product_name
      from public.order_items oi
      where oi.order_id = p_order_id and oi.variant_id is not null
      order by oi.variant_id
    loop
      select stock into v_cur_stock from public.product_variants where id = v_old_item.variant_id for update;
      if found then
        if v_cur_stock < v_old_item.qty then
          raise exception 'Cannot reactivate order: "%" only has % left in stock.', v_old_item.product_name, v_cur_stock;
        end if;
        update public.product_variants set stock = stock - v_old_item.qty where id = v_old_item.variant_id;
      end if;
    end loop;
    update public.orders set stock_locked = true where id = p_order_id;
    v_order.stock_locked := true;
  end if;

  if p_items is not null and jsonb_typeof(p_items) = 'array' then
    for v_new_item in
      select
        (elem->>'id')::uuid as item_id,
        (elem->>'qty')::integer as new_qty,
        (elem->>'unit_price_myr')::numeric(10,2) as new_price
      from jsonb_array_elements(p_items) as elem
    loop
      select * into v_old_item from public.order_items where id = v_new_item.item_id and order_id = p_order_id;
      if not found then
        continue;
      end if;

      v_delta := coalesce(v_new_item.new_qty, 0) - v_old_item.qty;

      if v_order.stock_locked and v_old_item.variant_id is not null and v_delta <> 0 then
        select stock into v_cur_stock from public.product_variants where id = v_old_item.variant_id for update;
        if found then
          if v_delta > 0 and v_cur_stock < v_delta then
            raise exception 'Not enough stock to increase "%": only % extra available.', v_old_item.product_name, v_cur_stock;
          end if;
          update public.product_variants set stock = stock - v_delta where id = v_old_item.variant_id;
        end if;
      end if;

      if coalesce(v_new_item.new_qty, 0) <= 0 then
        delete from public.order_items where id = v_old_item.id;
      else
        update public.order_items
        set qty = v_new_item.new_qty,
            unit_price_myr = greatest(0, coalesce(v_new_item.new_price, v_old_item.unit_price_myr)),
            line_total_myr = round(greatest(0, coalesce(v_new_item.new_price, v_old_item.unit_price_myr)) * v_new_item.new_qty, 2)
        where id = v_old_item.id;
      end if;
    end loop;
  end if;

  select coalesce(sum(line_total_myr), 0) into v_subtotal from public.order_items where order_id = p_order_id;
  v_total := greatest(0, round(v_subtotal + greatest(0, coalesce(p_shipping_fee_myr, 0)) - greatest(0, coalesce(p_discount_myr, 0)), 2));

  update public.orders
  set status = p_status,
      subtotal_myr = v_subtotal,
      shipping_fee_myr = greatest(0, coalesce(p_shipping_fee_myr, 0)),
      discount_myr = greatest(0, coalesce(p_discount_myr, 0)),
      total_myr = v_total,
      courier = trim(coalesce(p_courier, '')),
      tracking_number = trim(coalesce(p_tracking_number, '')),
      admin_note = coalesce(p_admin_note, ''),
      shipping_address = trim(coalesce(p_shipping_address, shipping_address))
  where id = p_order_id;

  return jsonb_build_object('ok', true, 'order_id', p_order_id, 'status', p_status, 'total_myr', v_total);
end;
$$;

-- ============================================================================
-- 7. Row Level Security (RLS) - Clean Non-Overlapping Policies
-- ============================================================================
alter table public.profiles enable row level security;
alter table public.store_settings enable row level security;
alter table public.products enable row level security;
alter table public.product_variants enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;

-- Profiles
drop policy if exists "profiles_select_own_or_admin" on public.profiles;
create policy "profiles_select_own_or_admin" on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or public.is_admin());

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles
  for update to authenticated
  using (id = (select auth.uid()) or public.is_admin())
  with check (id = (select auth.uid()) or public.is_admin());

-- Store Settings
drop policy if exists "settings_public_read" on public.store_settings;
create policy "settings_public_read" on public.store_settings
  for select to anon, authenticated
  using (true);

drop policy if exists "settings_admin_insert" on public.store_settings;
create policy "settings_admin_insert" on public.store_settings
  for insert to authenticated
  with check (public.is_admin());

drop policy if exists "settings_admin_update" on public.store_settings;
create policy "settings_admin_update" on public.store_settings
  for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists "settings_admin_delete" on public.store_settings;
create policy "settings_admin_delete" on public.store_settings
  for delete to authenticated
  using (public.is_admin());

-- Products
drop policy if exists "products_public_read" on public.products;
create policy "products_public_read" on public.products
  for select to anon, authenticated
  using (is_active = true or public.is_admin());

drop policy if exists "products_admin_insert" on public.products;
create policy "products_admin_insert" on public.products
  for insert to authenticated
  with check (public.is_admin());

drop policy if exists "products_admin_update" on public.products;
create policy "products_admin_update" on public.products
  for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists "products_admin_delete" on public.products;
create policy "products_admin_delete" on public.products
  for delete to authenticated
  using (public.is_admin());

-- Product Variants
drop policy if exists "variants_public_read" on public.product_variants;
create policy "variants_public_read" on public.product_variants
  for select to anon, authenticated
  using (true);

drop policy if exists "variants_admin_insert" on public.product_variants;
create policy "variants_admin_insert" on public.product_variants
  for insert to authenticated
  with check (public.is_admin());

drop policy if exists "variants_admin_update" on public.product_variants;
create policy "variants_admin_update" on public.product_variants
  for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists "variants_admin_delete" on public.product_variants;
create policy "variants_admin_delete" on public.product_variants
  for delete to authenticated
  using (public.is_admin());

-- Orders (mutations strictly via RPCs)
drop policy if exists "orders_select_own_or_admin" on public.orders;
create policy "orders_select_own_or_admin" on public.orders
  for select to authenticated
  using (user_id = (select auth.uid()) or public.is_admin());

-- Order Items
drop policy if exists "order_items_select_own_or_admin" on public.order_items;
create policy "order_items_select_own_or_admin" on public.order_items
  for select to authenticated
  using (
    exists (
      select 1 from public.orders o
      where o.id = order_items.order_id
        and (o.user_id = (select auth.uid()) or public.is_admin())
    )
  );

-- Lock down SECURITY DEFINER functions (revoke default PUBLIC execute)
revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to anon, authenticated;

revoke all on function public.create_order_and_lock_stock(text, text, text, text, jsonb) from public, anon;
grant execute on function public.create_order_and_lock_stock(text, text, text, text, jsonb) to authenticated;

revoke all on function public.admin_cancel_order_release_stock(uuid, text) from public, anon;
grant execute on function public.admin_cancel_order_release_stock(uuid, text) to authenticated;

revoke all on function public.admin_update_order(uuid, text, numeric, numeric, text, text, text, text, jsonb) from public, anon;
grant execute on function public.admin_update_order(uuid, text, numeric, numeric, text, text, text, text, jsonb) to authenticated;

-- Storage bucket for product images & payment QR uploaded from Admin Panel
insert into storage.buckets (id, name, public)
values ('shop-media', 'shop-media', true)
on conflict (id) do nothing;

drop policy if exists "shop_media_public_read" on storage.objects;
create policy "shop_media_public_read" on storage.objects
  for select to anon, authenticated
  using (bucket_id = 'shop-media');

drop policy if exists "shop_media_admin_upload" on storage.objects;
create policy "shop_media_admin_upload" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'shop-media' and public.is_admin());

drop policy if exists "shop_media_admin_update" on storage.objects;
create policy "shop_media_admin_update" on storage.objects
  for update to authenticated
  using (bucket_id = 'shop-media' and public.is_admin())
  with check (bucket_id = 'shop-media' and public.is_admin());

drop policy if exists "shop_media_admin_delete" on storage.objects;
create policy "shop_media_admin_delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'shop-media' and public.is_admin());
