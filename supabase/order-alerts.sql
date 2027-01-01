-- Emails everyone in "staff" when an order arrives, using Resend (https://resend.com).
-- The API key lives in Supabase Vault under the name resend_api_key, never in this file.
-- If the key is missing or anything goes wrong, the order is still saved.

create extension if not exists pg_net with schema extensions;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create function private.send_order_alert() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key text;
  v_to jsonb;
  v_items text;
begin
  select decrypted_secret into v_key
    from vault.decrypted_secrets where name = 'resend_api_key';
  select jsonb_agg(u.email) into v_to
    from public.staff s join auth.users u on u.id = s.user_id;
  if v_key is null or v_to is null then
    return null;
  end if;

  select string_agg((i ->> 'qty') || ' x ' || (i ->> 'name')
      || case when i ->> 'unit' = 'dozen' then ' (dozen)' else '' end, E'\n')
    into v_items from jsonb_array_elements(new.items) i;

  perform net.http_post(
    url := 'https://api.resend.com/emails',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || btrim(v_key),
      'Idempotency-Key', 'order-' || new.id),
    body := jsonb_build_object(
      'from', 'Nic''s Sweet Spot <orders@nicssweetspot.com>',
      'to', v_to,
      'subject', 'New order #' || new.id || ' for ' || to_char(new.pickup_date, 'FMDy, FMMon FMDD'),
      'text', 'New order #' || new.id || ' from ' || new.customer_name || E'\n\n'
        || 'Pickup: ' || to_char(new.pickup_date, 'FMDay, FMMonth FMDD') || ' ' || new.pickup_time || E'\n'
        || 'Estimated total: $' || new.estimated_total || E'\n\n'
        || v_items || E'\n\n'
        || 'See the details and reply to the customer:' || E'\n'
        || 'https://nicssweetspot.com/admin/'),
    timeout_milliseconds := 10000);
  return null;
exception when others then
  raise warning 'Order alert for #% was not sent: %', new.id, sqlerrm;
  return null;
end;
$$;

revoke all on function private.send_order_alert() from public, anon, authenticated;

create trigger send_order_alert after insert on public.orders
  for each row execute function private.send_order_alert();
