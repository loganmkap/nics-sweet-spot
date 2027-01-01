-- Lets Nic change prices, sold-out items and pickup days from the dashboard.
-- Run after setup.sql. Names, photos and descriptions stay in js/settings.js.

create table public.menu_items (
  id text primary key,
  name text not null,
  unit text not null,
  price numeric(6, 2) not null check (price > 0 and price <= 1000),
  available boolean not null default true,
  sort integer not null
);

create table public.pickup_settings (
  id boolean primary key default true check (id), -- only ever one row
  days text[] not null
    check (cardinality(days) > 0 and days <@ array['Sun','Mon','Tue','Wed','Thu','Fri','Sat']),
  notice_days integer not null check (notice_days between 0 and 60),
  weeks_ahead integer not null check (weeks_ahead between 1 and 52),
  full_dates date[] not null default '{}' check (cardinality(full_dates) <= 400),
  closed_dates date[] not null default '{}' check (cardinality(closed_dates) <= 400)
);

insert into public.menu_items (id, name, unit, price, sort) values
  ('sugar', 'Decorated Sugar Cookies', 'dozen', 36, 1),
  ('chip', 'Chocolate Chip Cookies', 'dozen', 18, 2),
  ('cupcakes', 'Cupcakes', 'dozen', 30, 3),
  ('favors', 'Party Favor Cookies', 'each', 4, 4),
  ('tray', 'Cookie Tray', 'tray', 45, 5),
  ('box', 'Seasonal Box', 'box', 28, 6);
insert into public.pickup_settings (days, notice_days, weeks_ahead)
  values (array['Wed', 'Fri', 'Sat', 'Sun'], 5, 10);

alter table public.menu_items enable row level security;
alter table public.pickup_settings enable row level security;

revoke all on public.menu_items, public.pickup_settings from public, anon, authenticated;
grant select on public.menu_items, public.pickup_settings to anon, authenticated;
grant update (price, available) on public.menu_items to authenticated;
grant update (days, notice_days, weeks_ahead, full_dates, closed_dates)
  on public.pickup_settings to authenticated;

create policy "Everyone sees the menu" on public.menu_items
  for select to anon, authenticated using (true);
create policy "Everyone sees pickup days" on public.pickup_settings
  for select to anon, authenticated using (true);
create policy "Staff update the menu" on public.menu_items
  for update to authenticated
  using (exists (select 1 from public.staff s where s.user_id = (select auth.uid())))
  with check (exists (select 1 from public.staff s where s.user_id = (select auth.uid())));
create policy "Staff update pickup days" on public.pickup_settings
  for update to authenticated
  using (exists (select 1 from public.staff s where s.user_id = (select auth.uid())))
  with check (exists (select 1 from public.staff s where s.user_id = (select auth.uid())));

-- Same as in setup.sql, but prices, sold-out items and pickup days are now checked here too.
create or replace function public.place_order(p_order jsonb) returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := btrim(coalesce(p_order ->> 'name', ''));
  v_email text := lower(btrim(coalesce(p_order ->> 'email', '')));
  v_today date := (now() at time zone 'America/Chicago')::date;
  v_rules public.pickup_settings;
  v_menu public.menu_items;
  v_pickup date;
  v_item jsonb;
  v_items jsonb := '[]'::jsonb;
  v_qty integer;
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

  -- One day of slack either way, for customers in another time zone.
  select * into strict v_rules from public.pickup_settings;
  v_pickup := (p_order ->> 'pickup_date')::date;
  if v_pickup is null
    or v_pickup < v_today
    or v_pickup < v_today + v_rules.notice_days - 1
    or v_pickup > v_today + v_rules.weeks_ahead * 7 + 1
    or not (to_char(v_pickup, 'Dy') = any (v_rules.days))
    or v_pickup = any (v_rules.full_dates)
    or v_pickup = any (v_rules.closed_dates) then
    raise exception 'DATE_UNAVAILABLE';
  end if;

  if jsonb_typeof(p_order -> 'items') is distinct from 'array'
    or jsonb_array_length(p_order -> 'items') not between 1 and 30 then
    raise exception 'Order has no items';
  end if;
  for v_item in select value from jsonb_array_elements(p_order -> 'items') loop
    v_qty := (v_item ->> 'qty')::integer;
    if v_qty is null or v_qty not between 1 and 500 then
      raise exception 'An item is not valid';
    end if;
    select * into v_menu from public.menu_items m
      where m.id = v_item ->> 'id' or (v_item ->> 'id' is null and m.name = v_item ->> 'name');
    if not found or not v_menu.available
      or v_menu.price is distinct from (v_item ->> 'price')::numeric then
      raise exception 'MENU_CHANGED';
    end if;
    v_total := v_total + v_qty * v_menu.price;
    v_items := v_items || jsonb_build_object(
      'name', v_menu.name, 'unit', v_menu.unit, 'qty', v_qty, 'price', v_menu.price);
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
