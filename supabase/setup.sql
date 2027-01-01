-- Nic's Sweet Spot: database setup for Supabase.
-- Visitors can only place an order, through place_order(). They can't read anything.
-- Only accounts listed in "staff" can see orders, and they can only change the status.

create table public.staff (
  user_id uuid primary key references auth.users (id) on delete cascade
);

create table public.orders (
  id bigint generated always as identity (start with 1001) primary key,
  created_at timestamptz not null default now(),
  status text not null default 'new'
    check (status in ('new', 'confirmed', 'baking', 'ready', 'picked_up', 'cancelled')),
  customer_name text not null,
  customer_email text not null,
  customer_phone text not null default '',
  items jsonb not null,
  estimated_total numeric(10, 2) not null,
  theme text not null default '',
  details text not null default '',
  notes text not null default '',
  pickup_date date not null,
  pickup_time text not null default ''
);

create index orders_created_at on public.orders (created_at desc);

alter table public.staff enable row level security;
alter table public.orders enable row level security;

revoke all on public.staff, public.orders from public, anon, authenticated;
grant select on public.staff to authenticated;
grant select, update (status) on public.orders to authenticated;

create policy "See own staff entry" on public.staff
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy "Staff read orders" on public.orders
  for select to authenticated
  using (exists (select 1 from public.staff s where s.user_id = (select auth.uid())));

create policy "Staff update orders" on public.orders
  for update to authenticated
  using (exists (select 1 from public.staff s where s.user_id = (select auth.uid())))
  with check (exists (select 1 from public.staff s where s.user_id = (select auth.uid())));

-- The only way an order gets in. Checks everything and returns the order number.
create function public.place_order(p_order jsonb) returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := btrim(coalesce(p_order ->> 'name', ''));
  v_email text := lower(btrim(coalesce(p_order ->> 'email', '')));
  v_pickup date;
  v_item jsonb;
  v_items jsonb := '[]'::jsonb;
  v_qty integer;
  v_price numeric;
  v_total numeric := 0;
  v_id bigint;
begin
  if char_length(v_name) not between 1 and 80 then
    raise exception 'Name is missing or too long';
  end if;
  if char_length(v_email) > 120 or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then
    raise exception 'Email is not valid';
  end if;
  if char_length(coalesce(p_order ->> 'phone', '')) > 30
    or char_length(coalesce(p_order ->> 'theme', '')) > 60
    or char_length(coalesce(p_order ->> 'details', '')) > 400
    or char_length(coalesce(p_order ->> 'notes', '')) > 400
    or char_length(coalesce(p_order ->> 'pickup_time', '')) > 60 then
    raise exception 'Some text is too long';
  end if;

  v_pickup := (p_order ->> 'pickup_date')::date;
  if v_pickup is null or v_pickup < current_date or v_pickup > current_date + 366 then
    raise exception 'Pickup date is not valid';
  end if;

  if jsonb_typeof(p_order -> 'items') is distinct from 'array'
    or jsonb_array_length(p_order -> 'items') not between 1 and 30 then
    raise exception 'Order has no items';
  end if;
  for v_item in select value from jsonb_array_elements(p_order -> 'items') loop
    v_qty := (v_item ->> 'qty')::integer;
    v_price := (v_item ->> 'price')::numeric;
    if v_qty is null or v_qty not between 1 and 500
      or v_price is null or v_price not between 0 and 1000
      or char_length(coalesce(v_item ->> 'name', '')) not between 1 and 80
      or char_length(coalesce(v_item ->> 'unit', '')) > 20 then
      raise exception 'An item is not valid';
    end if;
    v_total := v_total + v_qty * v_price;
    v_items := v_items || jsonb_build_object(
      'name', v_item ->> 'name', 'unit', coalesce(v_item ->> 'unit', ''),
      'qty', v_qty, 'price', v_price);
  end loop;

  -- Slows down spam.
  if (select count(*) from public.orders
      where customer_email = v_email and created_at > now() - interval '1 hour') >= 5
    or (select count(*) from public.orders
        where created_at > now() - interval '1 hour') >= 60 then
    raise exception 'Too many orders, please call or text instead';
  end if;

  insert into public.orders (customer_name, customer_email, customer_phone, items,
    estimated_total, theme, details, notes, pickup_date, pickup_time)
  values (v_name, v_email, btrim(coalesce(p_order ->> 'phone', '')), v_items, v_total,
    coalesce(p_order ->> 'theme', ''), coalesce(p_order ->> 'details', ''),
    coalesce(p_order ->> 'notes', ''), v_pickup, coalesce(p_order ->> 'pickup_time', ''))
  returning id into v_id;
  return v_id;
end;
$$;

revoke all on function public.place_order(jsonb) from public;
grant execute on function public.place_order(jsonb) to anon, authenticated;
