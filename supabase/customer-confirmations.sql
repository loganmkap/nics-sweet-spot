-- Emails the customer when their order arrives, using the same Resend key as order-alerts.sql.
-- Needs nicssweetspot.com verified in Resend. If anything goes wrong, the order is still saved.
--
-- Anyone can type any address into the order form, so this email never repeats free text such as
-- notes, and it stops after 3 emails per address or 40 in total in a day. That also keeps part of
-- Resend's free 100 emails a day for Nic's own alerts.

create function private.send_customer_confirmation() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key text;
  v_first text := split_part(btrim(new.customer_name), ' ', 1);
  v_when text := to_char(new.pickup_date, 'FMDay, FMMonth FMDD');
  v_total text := '$' || to_char(new.estimated_total, 'FM999990.00');
  v_theme text := '';
  v_lines text;
  v_rows text;
  v_note text := 'This is not a final confirmation yet. Nic reviews every order and will email you to '
    || 'confirm your total and pickup details. No payment has been taken.';
  v_help text := 'Need to change something, or have an allergy to mention? Reply to this email, '
    || 'or call or text 630-432-5195.';
  v_ignore text := 'If you didn''t place this order, reply and let us know.';
begin
  select decrypted_secret into v_key
    from vault.decrypted_secrets where name = 'resend_api_key';
  if v_key is null
    or (select count(*) from public.orders
        where customer_email = new.customer_email and created_at > now() - interval '1 day') > 3
    or (select count(*) from public.orders
        where created_at > now() - interval '1 day') > 40 then
    return null;
  end if;

  -- Only plain words get through, so nobody can slip a link into the email.
  if v_first !~ '^[[:alpha:]''’-]{1,30}$' then
    v_first := 'there';
  end if;
  if new.pickup_time ~ '^(Morning|Afternoon|Evening) [(][0-9apm –-]+[)]$' then
    v_when := v_when || ', ' || new.pickup_time;
  end if;
  if new.theme ~ '^[[:alpha:] ''’/-]{1,40}$' then
    v_theme := new.theme;
  end if;

  select string_agg(l.label || ': ' || l.amount, E'\n'),
      string_agg('<tr><td style="padding:6px 0">' || replace(replace(l.label, '&', '&amp;'), '<', '&lt;')
        || '</td><td style="padding:6px 0;text-align:right">' || l.amount || '</td></tr>', '')
    into v_lines, v_rows
    from (
      select (i ->> 'qty') || ' x ' || (i ->> 'name')
          || case when i ->> 'unit' = 'dozen' then ' (dozen)' else '' end as label,
        '$' || to_char((i ->> 'qty')::numeric * (i ->> 'price')::numeric, 'FM999990.00') as amount
      from jsonb_array_elements(new.items) i
    ) l;

  perform net.http_post(
    url := 'https://api.resend.com/emails',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || btrim(v_key),
      'Idempotency-Key', 'order-' || new.id || '-customer'),
    body := jsonb_build_object(
      'from', 'Nic''s Sweet Spot <orders@nicssweetspot.com>',
      'to', jsonb_build_array(new.customer_email),
      'reply_to', 'nicssweetspot@gmail.com',
      'subject', 'We got your order #' || new.id,
      'text', 'Hi ' || v_first || ',' || E'\n\n'
        || 'Thank you! We got your order #' || new.id || '.' || E'\n\n'
        || v_lines || E'\n' || 'Estimated total: ' || v_total || E'\n\n'
        || 'Pickup: ' || v_when || E'\n'
        || case when v_theme = '' then '' else 'Theme: ' || v_theme || E'\n' end || E'\n'
        || v_note || E'\n\n' || v_help || E'\n\n'
        || 'Nic''s Sweet Spot' || E'\n' || 'https://nicssweetspot.com' || E'\n\n' || v_ignore,
      'html', '<div style="max-width:520px;margin:0 auto;padding:24px;font-family:Arial,sans-serif;'
        || 'font-size:16px;line-height:1.5;color:#3A2420">'
        || '<h1 style="margin:0 0 16px;font-size:24px;color:#B4245D">Thank you, ' || v_first || '!</h1>'
        || '<p>We got your order <strong>#' || new.id || '</strong>.</p>'
        || '<table role="presentation" style="width:100%;border-collapse:collapse;'
        || 'border-top:1px solid #EAD9D4;border-bottom:1px solid #EAD9D4">' || v_rows
        || '<tr><td style="padding:6px 0"><strong>Estimated total</strong></td>'
        || '<td style="padding:6px 0;text-align:right"><strong>' || v_total || '</strong></td></tr></table>'
        || '<p><strong>Pickup:</strong> ' || v_when
        || case when v_theme = '' then '' else '<br><strong>Theme:</strong> ' || v_theme end || '</p>'
        || '<p>' || v_note || '</p><p>' || v_help || '</p>'
        || '<p><a href="https://nicssweetspot.com" style="color:#B4245D">Nic''s Sweet Spot</a></p>'
        || '<p style="font-size:13px;color:#6E524C">' || v_ignore || '</p></div>'),
    timeout_milliseconds := 10000);
  return null;
exception when others then
  raise warning 'Confirmation for order #% was not sent: %', new.id, sqlerrm;
  return null;
end;
$$;

revoke all on function private.send_customer_confirmation() from public, anon, authenticated;

create trigger send_customer_confirmation after insert on public.orders
  for each row execute function private.send_customer_confirmation();
