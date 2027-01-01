-- Emails everyone in "staff" when an order arrives, using Resend (https://resend.com).
-- The API key lives in Supabase Vault under the name resend_api_key, never in this file.
-- Run after email-design.sql. If the key is missing or anything goes wrong, the order is still saved.

create extension if not exists pg_net with schema extensions;

create function private.send_order_alert() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key text;
  v_to jsonb;
  v_items text;
  v_pickup text := to_char(new.pickup_date, 'FMDay, FMMonth FMDD')
    || case when new.pickup_time = '' then '' else ', ' || new.pickup_time end;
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
        || 'https://nicssweetspot.com/admin/',
      'html', private.email_page('New order #' || new.id, 'New order', new.id,
        new.customer_name || ', ' || private.dollars(new.estimated_total) || ', pickup ' || v_pickup,
        '<p style="margin:0 0 20px;font-family:Fredoka,''Trebuchet MS'',Arial,sans-serif;font-size:24px;'
          || 'font-weight:bold;line-height:1.2;color:#B4245D">You have a new order!</p>'
          || '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" '
          || 'style="margin-bottom:24px;color:#3A2420"><tr>' || private.email_fact('Customer', new.customer_name)
          || '</tr></table>' || private.email_items(new.items, new.estimated_total)
          || private.email_box('Pickup', '<strong>' || private.html(v_pickup) || '</strong>', '#DDF0E8')
          || '<div style="margin-top:24px;text-align:center"><a href="https://nicssweetspot.com/admin/" '
          || 'style="display:inline-block;padding:14px 28px;border-radius:999px;background:#B4245D;color:#FFFFFF;'
          || 'font-weight:bold;text-decoration:none">Open the order</a></div>',
        'The dashboard has the customer''s contact details, theme and notes.<br>'
          || 'Sent automatically by your website.')),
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
