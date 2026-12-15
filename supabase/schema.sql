-- RestaurantOS starter schema. Run once in Supabase SQL Editor.
create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  created_at timestamptz not null default now()
);

create table if not exists public.restaurants (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.restaurant_members (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'owner' check (role in ('owner','manager','cashier','kitchen')),
  created_at timestamptz not null default now(),
  unique (restaurant_id,user_id)
);

create table if not exists public.menu_items (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  name text not null,
  description text,
  price numeric(12,2) not null check (price >= 0),
  category text not null default 'Other',
  image_url text,
  available boolean not null default true,
  prep_minutes integer not null default 15 check (prep_minutes > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  name text not null,
  phone text not null,
  email text,
  address text,
  created_at timestamptz not null default now(),
  unique (restaurant_id, phone)
);

create table if not exists public.restaurant_tables (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  table_name text not null,
  capacity integer not null default 2 check (capacity > 0),
  section text,
  status text not null default 'available' check (status in ('available','occupied','reserved','cleaning')),
  created_at timestamptz not null default now()
);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  customer_id uuid references public.customers(id) on delete set null,
  order_number text not null,
  customer_name text not null,
  customer_phone text,
  delivery_address text,
  order_type text not null default 'takeaway' check (order_type in ('dine_in','takeaway','delivery')),
  table_id uuid references public.restaurant_tables(id) on delete set null,
  status text not null default 'new' check (status in ('new','confirmed','preparing','ready','served','out_for_delivery','completed','cancelled')),
  subtotal numeric(12,2) not null default 0,
  tax numeric(12,2) not null default 0,
  delivery_fee numeric(12,2) not null default 0,
  discount numeric(12,2) not null default 0,
  total numeric(12,2) not null default 0,
  payment_method text,
  payment_status text not null default 'unpaid',
  notes text,
  estimated_prep_minutes integer,
  scheduled_for timestamptz,
  confirmed_at timestamptz,
  preparation_started_at timestamptz,
  ready_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (restaurant_id, order_number)
);

create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  menu_item_id uuid references public.menu_items(id) on delete set null,
  item_name text not null,
  quantity integer not null check (quantity > 0),
  unit_price numeric(12,2) not null,
  line_total numeric(12,2) not null,
  instructions text,
  created_at timestamptz not null default now()
);

create table if not exists public.order_status_history (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  status text not null,
  changed_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);

create table if not exists public.reservations (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  customer_name text not null,
  phone text not null,
  guests integer not null check (guests > 0),
  reserved_for timestamptz not null,
  table_id uuid references public.restaurant_tables(id) on delete set null,
  status text not null default 'pending' check (status in ('pending','confirmed','rejected','cancelled','completed')),
  notes text,
  created_at timestamptz not null default now()
);

create index if not exists idx_members_user on public.restaurant_members(user_id);
create index if not exists idx_menu_restaurant on public.menu_items(restaurant_id);
create index if not exists idx_orders_restaurant_created on public.orders(restaurant_id,created_at desc);
create index if not exists idx_orders_restaurant_status on public.orders(restaurant_id,status);
create index if not exists idx_customers_restaurant on public.customers(restaurant_id);
create index if not exists idx_reservations_restaurant_time on public.reservations(restaurant_id,reserved_for);

create or replace function public.is_restaurant_member(target_restaurant uuid)
returns boolean language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.restaurant_members m where m.restaurant_id = target_restaurant and m.user_id = auth.uid()) $$;

alter table public.profiles enable row level security;
alter table public.restaurants enable row level security;
alter table public.restaurant_members enable row level security;
alter table public.menu_items enable row level security;
alter table public.customers enable row level security;
alter table public.restaurant_tables enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.order_status_history enable row level security;
alter table public.reservations enable row level security;

create policy "profile read own" on public.profiles for select to authenticated using (id = auth.uid());
create policy "profile insert own" on public.profiles for insert to authenticated with check (id = auth.uid());
create policy "profile update own" on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

create policy "members read own memberships" on public.restaurant_members for select to authenticated using (user_id = auth.uid());
create policy "restaurant members read restaurant" on public.restaurants for select to authenticated using (public.is_restaurant_member(id));
create policy "restaurant owner insert" on public.restaurants for insert to authenticated with check (true);
create policy "restaurant owner update" on public.restaurants for update to authenticated using (exists(select 1 from public.restaurant_members m where m.restaurant_id=id and m.user_id=auth.uid() and m.role='owner')) with check (exists(select 1 from public.restaurant_members m where m.restaurant_id=id and m.user_id=auth.uid() and m.role='owner'));
create policy "restaurant owner delete" on public.restaurants for delete to authenticated using (exists(select 1 from public.restaurant_members m where m.restaurant_id=id and m.user_id=auth.uid() and m.role='owner'));

-- Membership creation is constrained to the authenticated user. For production SaaS,
-- invite additional staff through a trusted server/Edge Function, not an open client insert.
create policy "create own owner membership" on public.restaurant_members for insert to authenticated with check (user_id = auth.uid() and role = 'owner' and exists(select 1 from public.restaurants r where r.id=restaurant_id));

create policy "menu member access" on public.menu_items for all to authenticated using (public.is_restaurant_member(restaurant_id)) with check (public.is_restaurant_member(restaurant_id));
create policy "customer member access" on public.customers for all to authenticated using (public.is_restaurant_member(restaurant_id)) with check (public.is_restaurant_member(restaurant_id));
create policy "tables member access" on public.restaurant_tables for all to authenticated using (public.is_restaurant_member(restaurant_id)) with check (public.is_restaurant_member(restaurant_id));
create policy "orders member access" on public.orders for all to authenticated using (public.is_restaurant_member(restaurant_id)) with check (public.is_restaurant_member(restaurant_id));
create policy "reservations member access" on public.reservations for all to authenticated using (public.is_restaurant_member(restaurant_id)) with check (public.is_restaurant_member(restaurant_id));
create policy "order items member access" on public.order_items for all to authenticated using (exists(select 1 from public.orders o where o.id=order_id and public.is_restaurant_member(o.restaurant_id))) with check (exists(select 1 from public.orders o where o.id=order_id and public.is_restaurant_member(o.restaurant_id)));
create policy "order history member access" on public.order_status_history for all to authenticated using (exists(select 1 from public.orders o where o.id=order_id and public.is_restaurant_member(o.restaurant_id))) with check (exists(select 1 from public.orders o where o.id=order_id and public.is_restaurant_member(o.restaurant_id)));

create or replace function public.set_updated_at()
returns trigger language plpgsql as $$ begin new.updated_at = now(); return new; end; $$;
create trigger restaurants_updated_at before update on public.restaurants for each row execute function public.set_updated_at();
create trigger menu_items_updated_at before update on public.menu_items for each row execute function public.set_updated_at();
create trigger orders_updated_at before update on public.orders for each row execute function public.set_updated_at();

-- Add orders to Realtime in Supabase if you want live kitchen/order subscriptions.

-- PHASE 2: safe public storefront RPCs. Public users can read only published-style
-- restaurant identity and available menu items through this function. Orders and
-- reservations are created server-side with prices recalculated from menu_items.
create or replace function public.public_restaurant_catalog(restaurant_slug text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'restaurant', jsonb_build_object('id', r.id, 'name', r.name, 'slug', r.slug),
    'menu', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id, 'name', m.name, 'description', m.description,
        'price', m.price, 'category', m.category, 'image_url', m.image_url,
        'available', m.available, 'prep_minutes', m.prep_minutes
      ) order by m.category, m.name)
      from public.menu_items m where m.restaurant_id = r.id and m.available = true
    ), '[]'::jsonb)
  )
  from public.restaurants r where r.slug = restaurant_slug
  limit 1;
$$;

create or replace function public.public_create_order(
  p_restaurant_slug text,
  p_customer_name text,
  p_customer_phone text,
  p_order_type text,
  p_delivery_address text,
  p_payment_method text,
  p_notes text,
  p_items jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_restaurant public.restaurants%rowtype;
  v_customer_id uuid;
  v_order_id uuid;
  v_order_number text;
  v_subtotal numeric(12,2) := 0;
  v_total numeric(12,2) := 0;
  v_line record;
  v_menu public.menu_items%rowtype;
  v_quantity integer;
  v_prep integer := 0;
begin
  if length(trim(coalesce(p_customer_name,''))) < 2 then raise exception 'Please enter your name.'; end if;
  if length(regexp_replace(coalesce(p_customer_phone,''), '[^0-9]', '', 'g')) < 7 then raise exception 'Please enter a valid phone number.'; end if;
  if p_order_type not in ('delivery','takeaway','dine_in') then raise exception 'Invalid order type.'; end if;
  if p_order_type = 'delivery' and length(trim(coalesce(p_delivery_address,''))) < 5 then raise exception 'Delivery address is required.'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) < 1 or jsonb_array_length(p_items) > 30 then raise exception 'Your cart is empty or too large.'; end if;

  select * into v_restaurant from public.restaurants where slug = p_restaurant_slug;
  if not found then raise exception 'Restaurant not found.'; end if;

  for v_line in select value from jsonb_array_elements(p_items) loop
    v_quantity := (v_line.value->>'quantity')::integer;
    if v_quantity < 1 or v_quantity > 25 then raise exception 'Invalid item quantity.'; end if;
    select * into v_menu from public.menu_items
      where id = (v_line.value->>'menu_item_id')::uuid
        and restaurant_id = v_restaurant.id and available = true;
    if not found then raise exception 'An item is no longer available. Please refresh your menu.'; end if;
    v_subtotal := v_subtotal + (v_menu.price * v_quantity);
    v_prep := greatest(v_prep, v_menu.prep_minutes);
  end loop;
  if v_subtotal <= 0 then raise exception 'Order total must be greater than zero.'; end if;
  v_total := v_subtotal;

  insert into public.customers(restaurant_id,name,phone,address)
  values(v_restaurant.id,trim(p_customer_name),trim(p_customer_phone),nullif(trim(coalesce(p_delivery_address,'')),''))
  on conflict (restaurant_id,phone) do update set name=excluded.name, address=coalesce(excluded.address,customers.address)
  returning id into v_customer_id;

  v_order_number := 'R' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,8));
  insert into public.orders(restaurant_id,customer_id,order_number,customer_name,customer_phone,delivery_address,order_type,status,subtotal,total,payment_method,payment_status,notes,estimated_prep_minutes)
  values(v_restaurant.id,v_customer_id,v_order_number,trim(p_customer_name),trim(p_customer_phone),nullif(trim(coalesce(p_delivery_address,'')),''),p_order_type,'new',v_subtotal,v_total,coalesce(nullif(p_payment_method,''),'cash'),'unpaid',p_notes,v_prep)
  returning id into v_order_id;

  for v_line in select value from jsonb_array_elements(p_items) loop
    v_quantity := (v_line.value->>'quantity')::integer;
    select * into v_menu from public.menu_items where id=(v_line.value->>'menu_item_id')::uuid and restaurant_id=v_restaurant.id and available=true;
    insert into public.order_items(order_id,menu_item_id,item_name,quantity,unit_price,line_total,instructions)
    values(v_order_id,v_menu.id,v_menu.name,v_quantity,v_menu.price,v_menu.price*v_quantity,nullif(left(coalesce(v_line.value->>'instructions',''),300),''));
  end loop;
  insert into public.order_status_history(order_id,status) values(v_order_id,'new');
  return jsonb_build_object('order_id',v_order_id,'order_number',v_order_number,'total',v_total);
end;
$$;

create or replace function public.public_create_reservation(
  p_restaurant_slug text,
  p_customer_name text,
  p_phone text,
  p_guests integer,
  p_reserved_for timestamptz,
  p_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare v_restaurant public.restaurants%rowtype; v_id uuid;
begin
  if length(trim(coalesce(p_customer_name,''))) < 2 then raise exception 'Please enter your name.'; end if;
  if length(regexp_replace(coalesce(p_phone,''), '[^0-9]', '', 'g')) < 7 then raise exception 'Please enter a valid phone number.'; end if;
  if p_guests < 1 or p_guests > 20 then raise exception 'Guest count must be between 1 and 20.'; end if;
  if p_reserved_for <= now() then raise exception 'Choose a future date and time.'; end if;
  select * into v_restaurant from public.restaurants where slug=p_restaurant_slug;
  if not found then raise exception 'Restaurant not found.'; end if;
  insert into public.reservations(restaurant_id,customer_name,phone,guests,reserved_for,status,notes)
  values(v_restaurant.id,trim(p_customer_name),trim(p_phone),p_guests,p_reserved_for,'pending',left(coalesce(p_notes,''),500))
  returning id into v_id;
  return jsonb_build_object('reservation_id',v_id,'status','pending');
end;
$$;

revoke all on function public.public_restaurant_catalog(text) from public;
revoke all on function public.public_create_order(text,text,text,text,text,text,text,jsonb) from public;
revoke all on function public.public_create_reservation(text,text,text,integer,timestamptz,text) from public;
grant execute on function public.public_restaurant_catalog(text) to anon, authenticated;
grant execute on function public.public_create_order(text,text,text,text,text,text,text,jsonb) to anon, authenticated;
grant execute on function public.public_create_reservation(text,text,text,integer,timestamptz,text) to anon, authenticated;


-- PHASE 2 security hardening: prevent one signed-in user from claiming ownership
-- of another restaurant by inserting a membership row. Existing owners are backfilled.
alter table public.restaurants
  add column if not exists owner_id uuid references auth.users(id) on delete set null default auth.uid();
update public.restaurants r
set owner_id = m.user_id
from public.restaurant_members m
where m.restaurant_id = r.id and m.role = 'owner' and r.owner_id is null;
drop policy if exists "restaurant owner insert" on public.restaurants;
create policy "restaurant owner insert" on public.restaurants
  for insert to authenticated with check (owner_id = auth.uid());
drop policy if exists "create own owner membership" on public.restaurant_members;
create policy "create own owner membership" on public.restaurant_members
  for insert to authenticated
  with check (user_id = auth.uid() and role = 'owner' and exists (
    select 1 from public.restaurants r where r.id = restaurant_id and r.owner_id = auth.uid()
  ));
