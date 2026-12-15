-- RestaurantOS Phase 3 migration. Run AFTER supabase/schema.sql.
alter table public.restaurants add column if not exists tagline text default 'Freshly made · made with care';
alter table public.restaurants add column if not exists hero_title text default 'Good food. Good moments.';
alter table public.restaurants add column if not exists hero_description text default 'Explore our menu and order your favourites online.';
alter table public.restaurants add column if not exists about_text text default '';
alter table public.restaurants add column if not exists primary_color text default '#283027';
alter table public.restaurants add column if not exists accent_color text default '#e6c58d';
alter table public.restaurants add column if not exists logo_url text;
alter table public.restaurants add column if not exists cover_image_url text;
alter table public.restaurants add column if not exists phone text;
alter table public.restaurants add column if not exists address text;
alter table public.restaurants add column if not exists currency text default 'PKR';

create table if not exists public.inventory_items (
 id uuid primary key default gen_random_uuid(), restaurant_id uuid not null references public.restaurants(id) on delete cascade,
 name text not null, unit text not null default 'pcs', quantity numeric(12,2) not null default 0 check(quantity>=0),
 low_stock_at numeric(12,2) not null default 5 check(low_stock_at>=0), cost_per_unit numeric(12,2) not null default 0 check(cost_per_unit>=0),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique(restaurant_id,name)
);
create table if not exists public.inventory_movements (
 id uuid primary key default gen_random_uuid(), restaurant_id uuid not null references public.restaurants(id) on delete cascade,
 inventory_item_id uuid not null references public.inventory_items(id) on delete cascade, delta numeric(12,2) not null,
 reason text, created_by uuid references auth.users(id), created_at timestamptz not null default now()
);
create table if not exists public.payment_settings (
 id uuid primary key default gen_random_uuid(), restaurant_id uuid not null unique references public.restaurants(id) on delete cascade,
 provider text not null default 'stripe', enabled boolean not null default false, publishable_key text,
 currency text not null default 'PKR', instructions text, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.payment_transactions (
 id uuid primary key default gen_random_uuid(), restaurant_id uuid not null references public.restaurants(id) on delete cascade,
 order_id uuid not null references public.orders(id) on delete cascade, provider text not null, provider_session_id text unique,
 amount numeric(12,2) not null, currency text not null, status text not null default 'pending', created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists inventory_restaurant_idx on public.inventory_items(restaurant_id);
create index if not exists payment_tx_restaurant_idx on public.payment_transactions(restaurant_id,created_at desc);

alter table public.inventory_items enable row level security;
alter table public.inventory_movements enable row level security;
alter table public.payment_settings enable row level security;
alter table public.payment_transactions enable row level security;
drop policy if exists "inventory member access" on public.inventory_items;
create policy "inventory member access" on public.inventory_items for all to authenticated using(public.is_restaurant_member(restaurant_id)) with check(public.is_restaurant_member(restaurant_id));
drop policy if exists "inventory movement member access" on public.inventory_movements;
create policy "inventory movement member access" on public.inventory_movements for all to authenticated using(public.is_restaurant_member(restaurant_id)) with check(public.is_restaurant_member(restaurant_id));
drop policy if exists "payment settings member access" on public.payment_settings;
create policy "payment settings member access" on public.payment_settings for all to authenticated using(public.is_restaurant_member(restaurant_id)) with check(public.is_restaurant_member(restaurant_id));
drop policy if exists "payment transaction member read" on public.payment_transactions;
create policy "payment transaction member read" on public.payment_transactions for select to authenticated using(public.is_restaurant_member(restaurant_id));

-- Add owner-only staff management; no client can promote themselves.
drop policy if exists "members read own memberships" on public.restaurant_members;
create policy "members read restaurant team" on public.restaurant_members for select to authenticated using(public.is_restaurant_member(restaurant_id));
drop policy if exists "owner update staff roles" on public.restaurant_members;
create policy "owner update staff roles" on public.restaurant_members for update to authenticated using(exists(select 1 from public.restaurant_members own where own.restaurant_id=restaurant_members.restaurant_id and own.user_id=auth.uid() and own.role='owner')) with check(role in ('manager','cashier','kitchen','owner'));

-- Keep order status history and timestamps in sync when staff update the order.
create or replace function public.track_order_status_change() returns trigger language plpgsql security definer set search_path=public as $$
begin
 if new.status is distinct from old.status then
  insert into public.order_status_history(order_id,status,changed_by) values(new.id,new.status,auth.uid());
  if new.status='confirmed' then new.confirmed_at=coalesce(new.confirmed_at,now()); end if;
  if new.status='preparing' then new.preparation_started_at=coalesce(new.preparation_started_at,now()); end if;
  if new.status='ready' then new.ready_at=coalesce(new.ready_at,now()); end if;
  if new.status in ('completed','served') then new.completed_at=coalesce(new.completed_at,now()); end if;
 end if;
 new.updated_at=now(); return new;
end; $$;
drop trigger if exists orders_status_history on public.orders;
create trigger orders_status_history before update on public.orders for each row execute function public.track_order_status_change();

-- Public storefront can safely read branding fields through this definer function.
create or replace function public.public_restaurant_catalog(restaurant_slug text)
returns jsonb language plpgsql stable security definer set search_path=public as $$
declare v_restaurant public.restaurants%rowtype; v_menu jsonb;
begin
 select * into v_restaurant from public.restaurants where slug=restaurant_slug;
 if not found then return jsonb_build_object('restaurant',null,'menu','[]'::jsonb); end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',m.id,'name',m.name,'description',m.description,'price',m.price,'category',m.category,'image_url',m.image_url,'available',m.available,'prep_minutes',m.prep_minutes) order by m.category,m.name),'[]'::jsonb)
 into v_menu from public.menu_items m where m.restaurant_id=v_restaurant.id and m.available=true;
 return jsonb_build_object('restaurant',jsonb_build_object('id',v_restaurant.id,'name',v_restaurant.name,'slug',v_restaurant.slug,'tagline',v_restaurant.tagline,'hero_title',v_restaurant.hero_title,'hero_description',v_restaurant.hero_description,'about_text',v_restaurant.about_text,'primary_color',v_restaurant.primary_color,'accent_color',v_restaurant.accent_color,'logo_url',v_restaurant.logo_url,'cover_image_url',v_restaurant.cover_image_url,'phone',v_restaurant.phone,'address',v_restaurant.address,'currency',v_restaurant.currency),'menu',v_menu);
end; $$;
revoke all on function public.public_restaurant_catalog(text) from public;
grant execute on function public.public_restaurant_catalog(text) to anon,authenticated;

-- Role-aware permissions. The helper is SECURITY DEFINER to avoid RLS recursion.
create or replace function public.has_restaurant_role(target_restaurant uuid, allowed_roles text[])
returns boolean language sql stable security definer set search_path=public
as $$ select exists(select 1 from public.restaurant_members m where m.restaurant_id=target_restaurant and m.user_id=auth.uid() and m.role=any(allowed_roles)) $$;

drop policy if exists "menu member access" on public.menu_items;
create policy "menu read by members" on public.menu_items for select to authenticated using(public.is_restaurant_member(restaurant_id));
create policy "menu manage by managers" on public.menu_items for all to authenticated using(public.has_restaurant_role(restaurant_id,array['owner','manager'])) with check(public.has_restaurant_role(restaurant_id,array['owner','manager']));
drop policy if exists "customer member access" on public.customers;
create policy "customer read by staff" on public.customers for select to authenticated using(public.has_restaurant_role(restaurant_id,array['owner','manager','cashier']));
create policy "customer manage by front desk" on public.customers for all to authenticated using(public.has_restaurant_role(restaurant_id,array['owner','manager','cashier'])) with check(public.has_restaurant_role(restaurant_id,array['owner','manager','cashier']));
drop policy if exists "tables member access" on public.restaurant_tables;
create policy "tables manage by managers" on public.restaurant_tables for all to authenticated using(public.has_restaurant_role(restaurant_id,array['owner','manager'])) with check(public.has_restaurant_role(restaurant_id,array['owner','manager']));
drop policy if exists "orders member access" on public.orders;
create policy "orders read by staff" on public.orders for select to authenticated using(public.is_restaurant_member(restaurant_id));
create policy "orders create by front desk" on public.orders for insert to authenticated with check(public.has_restaurant_role(restaurant_id,array['owner','manager','cashier']));
create policy "orders update by staff" on public.orders for update to authenticated using(public.has_restaurant_role(restaurant_id,array['owner','manager','cashier','kitchen'])) with check(public.has_restaurant_role(restaurant_id,array['owner','manager','cashier','kitchen']));
create policy "orders delete by managers" on public.orders for delete to authenticated using(public.has_restaurant_role(restaurant_id,array['owner','manager']));
drop policy if exists "reservations member access" on public.reservations;
create policy "reservations read by front desk" on public.reservations for select to authenticated using(public.has_restaurant_role(restaurant_id,array['owner','manager','cashier']));
create policy "reservations manage by front desk" on public.reservations for all to authenticated using(public.has_restaurant_role(restaurant_id,array['owner','manager','cashier'])) with check(public.has_restaurant_role(restaurant_id,array['owner','manager','cashier']));
drop policy if exists "inventory member access" on public.inventory_items;
create policy "inventory manager access" on public.inventory_items for all to authenticated using(public.has_restaurant_role(restaurant_id,array['owner','manager'])) with check(public.has_restaurant_role(restaurant_id,array['owner','manager']));
drop policy if exists "inventory movement member access" on public.inventory_movements;
create policy "inventory movement manager access" on public.inventory_movements for all to authenticated using(public.has_restaurant_role(restaurant_id,array['owner','manager'])) with check(public.has_restaurant_role(restaurant_id,array['owner','manager']));
drop policy if exists "payment settings member access" on public.payment_settings;
create policy "payment settings owner access" on public.payment_settings for all to authenticated using(public.has_restaurant_role(restaurant_id,array['owner'])) with check(public.has_restaurant_role(restaurant_id,array['owner']));
drop policy if exists "owner update staff roles" on public.restaurant_members;
create or replace function public.is_restaurant_owner(target_restaurant uuid)
returns boolean language sql stable security definer set search_path=public
as $$ select exists(select 1 from public.restaurant_members m where m.restaurant_id=target_restaurant and m.user_id=auth.uid() and m.role='owner') $$;
create policy "owner update staff roles" on public.restaurant_members for update to authenticated using(public.is_restaurant_owner(restaurant_id)) with check(role in ('manager','cashier','kitchen','owner') and public.is_restaurant_owner(restaurant_id));

-- Publicly readable restaurant brand images; writes are restricted to signed-in members
-- whose first folder segment is their restaurant UUID.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('restaurant-assets','restaurant-assets',true,5242880,array['image/png','image/jpeg','image/webp','image/svg+xml'])
on conflict(id) do update set public=true,file_size_limit=5242880,allowed_mime_types=excluded.allowed_mime_types;
drop policy if exists "restaurant asset public read" on storage.objects;
create policy "restaurant asset public read" on storage.objects for select using(bucket_id='restaurant-assets');
drop policy if exists "restaurant asset member upload" on storage.objects;
create policy "restaurant asset member upload" on storage.objects for insert to authenticated with check(bucket_id='restaurant-assets' and public.is_restaurant_member((storage.foldername(name))[1]::uuid));
drop policy if exists "restaurant asset member update" on storage.objects;
create policy "restaurant asset member update" on storage.objects for update to authenticated using(bucket_id='restaurant-assets' and public.is_restaurant_member((storage.foldername(name))[1]::uuid)) with check(bucket_id='restaurant-assets' and public.is_restaurant_member((storage.foldername(name))[1]::uuid));
drop policy if exists "restaurant asset member delete" on storage.objects;
create policy "restaurant asset member delete" on storage.objects for delete to authenticated using(bucket_id='restaurant-assets' and public.is_restaurant_member((storage.foldername(name))[1]::uuid));
