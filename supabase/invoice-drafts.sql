-- Makes a draft invoice when Nic confirms an order. Run after invoices.sql.
-- Nothing is emailed: Nic checks the draft and sends it. If anything goes wrong, the order still changes.

create function private.draft_invoice() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.invoices (id, order_id, customer_name, customer_email, items, total, due_date)
  select new.id, new.id,
    btrim(regexp_replace(new.customer_name, '[[:cntrl:]]+', ' ', 'g')), new.customer_email,
    jsonb_agg(jsonb_build_object(
      'name', (i ->> 'name') || case when i ->> 'unit' = 'dozen' then ' (dozen)' else '' end,
      'qty', (i ->> 'qty')::integer,
      'price', round((i ->> 'price')::numeric, 2)) order by n),
    sum((i ->> 'qty')::integer * round((i ->> 'price')::numeric, 2)),
    greatest(new.pickup_date, current_date)
  from jsonb_array_elements(new.items) with ordinality t(i, n)
  on conflict do nothing; -- the order already has an invoice
  return null;
exception when others then
  raise warning 'No draft invoice for order #%: %', new.id, sqlerrm;
  return null;
end;
$$;

revoke all on function private.draft_invoice() from public, anon, authenticated;

create trigger draft_invoice after update of status on public.orders
  for each row
  when (old.status in ('new', 'cancelled') and new.status in ('confirmed', 'baking', 'ready', 'picked_up'))
  execute function private.draft_invoice();
