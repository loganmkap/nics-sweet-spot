-- Invoices Nic creates, emails and marks paid in the dashboard. Nothing is paid online.
-- Run after customer-confirmations.sql: it uses the same Resend key and sender.
-- Staff can read invoices. Every change goes through the functions below.

create table public.invoice_settings (
  id boolean primary key default true check (id), -- only ever one row
  venmo text not null default '' check (venmo ~ '^(@?[A-Za-z0-9_-]{2,40})?$'),
  zelle text not null default '' check (char_length(zelle) <= 80 and zelle !~ '[[:cntrl:]]'),
  cash boolean not null default false
);
insert into public.invoice_settings default values;

create table public.invoices (
  id bigint primary key, -- the order's number, or the next free one
  order_id bigint unique references public.orders (id),
  created_at timestamptz not null default now(),
  status text not null default 'draft' check (status in ('draft', 'sent', 'paid', 'cancelled')),
  customer_name text not null,
  customer_email text not null,
  items jsonb not null,
  total numeric(10, 2) not null check (total > 0),
  note text not null default '',
  due_date date not null,
  sent_at timestamptz,
  changed boolean not null default false, -- edited since it was last sent
  reminded_at timestamptz,
  paid_on date,
  paid_with text check (paid_with in ('Venmo', 'Zelle', 'Cash', 'Other')),
  email_kind text check (email_kind in ('invoice', 'reminder', 'receipt')),
  email_status text check (email_status in ('sending', 'sent', 'failed')),
  emailed_at timestamptz,
  email_request bigint,
  check ((status = 'paid') = (paid_on is not null and paid_with is not null))
);

alter table public.invoice_settings enable row level security;
alter table public.invoices enable row level security;
revoke all on public.invoice_settings, public.invoices from public, anon, authenticated;
grant select on public.invoice_settings, public.invoices to authenticated;
grant update (venmo, zelle, cash) on public.invoice_settings to authenticated;

create policy "Staff read invoices" on public.invoices
  for select to authenticated
  using (exists (select 1 from public.staff s where s.user_id = (select auth.uid())));
create policy "Staff read invoice settings" on public.invoice_settings
  for select to authenticated
  using (exists (select 1 from public.staff s where s.user_id = (select auth.uid())));
create policy "Staff update invoice settings" on public.invoice_settings
  for update to authenticated
  using (exists (select 1 from public.staff s where s.user_id = (select auth.uid())))
  with check (exists (select 1 from public.staff s where s.user_id = (select auth.uid())));

-- ---------- Helpers ----------

create function private.require_staff() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.staff where user_id = auth.uid()) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
end;
$$;

create function private.html(p text) returns text
language sql immutable set search_path = '' as $$
  select replace(replace(replace(replace(p, '&', '&amp;'), '<', '&lt;'), '>', '&gt;'), '"', '&quot;');
$$;

create function private.dollars(p numeric) returns text
language sql immutable set search_path = '' as $$
  select case when p < 0 then '-' else '' end || '$' || to_char(abs(p), 'FM9999990.00');
$$;

-- One small heading with a value under it, for the top of the email.
create function private.email_fact(p_label text, p_value text) returns text
language sql immutable set search_path = '' as $$
  select '<td style="width:33%;padding:0 8px 0 0;vertical-align:top;font-size:15px;font-weight:bold">'
    || '<span style="font-size:12px;letter-spacing:.5px;color:#6E524C">' || upper(p_label) || '</span><br>'
    || private.html(p_value) || '</td>';
$$;

-- Builds the email for one invoice. p_kind is invoice, reminder or receipt.
-- Email apps only understand simple HTML, so the layout is tables with the styles written in.
create function private.invoice_email(v public.invoices, p_kind text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_pay public.invoice_settings;
  v_first text := split_part(v.customer_name, ' ', 1);
  v_due text := to_char(v.due_date, 'FMDay, FMMonth FMDD');
  v_total text := private.dollars(v.total);
  v_pickup text;
  v_lines text;
  v_rows text;
  v_title text;
  v_intro text;
  v_facts text[] := '{}';
  v_top text := private.email_fact('Billed to', v.customer_name);
  v_ways text := '';
  v_way_rows text := '';
  v_box text := '<div style="margin-top:20px;padding:16px 18px;border-radius:14px;background:';
  v_label text := '<div style="font-size:12px;font-weight:bold;letter-spacing:.5px;color:#6E524C">';
  v_display text := 'font-family:Fredoka,''Trebuchet MS'',Arial,sans-serif;';
  v_text text;
  v_html text;
  v_help text := 'Questions about this? Reply to this email, or call or text 630-432-5195.';
begin
  select * into v_pay from public.invoice_settings;
  select to_char(o.pickup_date, 'FMDay, FMMonth FMDD')
      || case when o.pickup_time = '' then '' else ', ' || o.pickup_time end
    into v_pickup from public.orders o where o.id = v.order_id;

  if p_kind = 'receipt' then
    v_title := 'Receipt for invoice #' || v.id;
    v_intro := 'Thank you! Your payment of ' || v_total || ' was received.';
    v_facts := v_facts || ('Paid: ' || to_char(v.paid_on, 'FMMonth FMDD, YYYY')
      || case when v.paid_with = 'Other' then '' else ', ' || v.paid_with end);
    v_top := v_top || private.email_fact('Paid on', to_char(v.paid_on, 'FMMon FMDD, YYYY'))
      || case when v.paid_with = 'Other' then '' else private.email_fact('Paid with', v.paid_with) end;
  else
    if p_kind = 'reminder' then
      v_title := 'Reminder: invoice #' || v.id;
      v_intro := 'This is a friendly reminder that your invoice is still open. '
        || 'If you already paid, thank you, and please let us know.';
    elsif v.sent_at is not null and v.changed then
      v_title := 'Updated invoice #' || v.id;
      v_intro := 'Here is your updated invoice. It replaces the one we sent before.';
    else
      v_title := 'Invoice #' || v.id;
      v_intro := 'Here is your invoice. Thank you for your order!';
    end if;
    v_facts := v_facts || ('Please pay by: ' || v_due);
    v_top := v_top
      || private.email_fact('Issued', to_char(
        case when p_kind = 'reminder' then v.sent_at else now() end at time zone 'America/Chicago', 'FMMon FMDD, YYYY'))
      || private.email_fact('Pay by', to_char(v.due_date, 'FMDy, FMMon FMDD'));

    select coalesce(string_agg('- ' || w.name || ': ' || w.value, E'\n' order by w.n), ''),
        coalesce(string_agg('<tr><td style="padding:5px 12px 5px 0;font-weight:bold">' || w.name
          || '</td><td style="padding:5px 0;text-align:right;word-break:break-word">' || private.html(w.value)
          || '</td></tr>', '' order by w.n), '')
      into v_ways, v_way_rows
      from (values
        (1, 'Venmo', case when v_pay.venmo <> '' then '@' || ltrim(v_pay.venmo, '@') end),
        (2, 'Zelle', nullif(v_pay.zelle, '')),
        (3, 'Cash', case when v_pay.cash then 'At pickup' end)) w(n, name, value)
      where w.value is not null;
  end if;
  if v_pickup is not null then
    v_facts := v_facts || ('Pickup: ' || v_pickup);
  end if;

  select string_agg(l.qty || ' x ' || l.name || ': ' || l.amount, E'\n' order by l.n),
      string_agg('<tr><td style="padding:12px 12px 12px 0;border-bottom:1px solid #F3E7E3;word-break:break-word">'
        || '<strong>' || private.html(l.name) || '</strong><br><span style="font-size:14px;color:#6E524C">'
        || l.qty || ' &times; ' || l.price || '</span></td>'
        || '<td style="padding:12px 0;border-bottom:1px solid #F3E7E3;text-align:right;vertical-align:top;'
        || 'font-weight:bold;white-space:nowrap">' || l.amount || '</td></tr>', '' order by l.n)
    into v_lines, v_rows
    from (
      select n, i ->> 'qty' as qty, i ->> 'name' as name, private.dollars((i ->> 'price')::numeric) as price,
        private.dollars((i ->> 'qty')::numeric * (i ->> 'price')::numeric) as amount
      from jsonb_array_elements(v.items) with ordinality t(i, n)
    ) l;

  v_text := 'Hi ' || v_first || ',' || E'\n\n' || v_intro || E'\n\n'
    || v_lines || E'\n' || 'Total: ' || v_total || E'\n\n'
    || array_to_string(v_facts, E'\n') || E'\n\n'
    || case when v_ways = '' then '' else 'How to pay:' || E'\n' || v_ways || E'\n'
      || 'Please put invoice #' || v.id || ' in the note.' || E'\n\n' end
    || case when v.note = '' or p_kind = 'receipt' then '' else 'Note from Nic: ' || v.note || E'\n\n' end
    || v_help || E'\n\n' || 'Nic''s Sweet Spot' || E'\n' || 'https://nicssweetspot.com';

  v_html := '<!doctype html><html lang="en"><head><meta charset="utf-8">'
    || '<meta name="viewport" content="width=device-width, initial-scale=1">'
    || '<meta name="color-scheme" content="light"><title>' || v_title || '</title></head>'
    || '<body style="margin:0;padding:0;background:#F4EEEC">'
    -- Shown next to the subject in the inbox, not in the email itself.
    || '<div style="display:none;max-height:0;overflow:hidden">' || v_total
    || case when p_kind = 'receipt' then ' received. Thank you!' else ', please pay by ' || v_due || '.' end || '</div>'
    || '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F4EEEC">'
    || '<tr><td align="center" style="padding:24px 12px">'
    || '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;'
    || 'background:#FFFFFF;border-radius:22px;font-family:''Nunito Sans'',Arial,sans-serif;font-size:16px;'
    || 'line-height:1.5;color:#3A2420;text-align:left">'
    || '<tr><td style="padding:22px 24px;border-bottom:1px solid #F3E7E3">'
    || '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="color:#3A2420"><tr>'
    || '<td width="68"><img src="https://nicssweetspot.com/images/apple-touch-icon.png" width="56" height="56" alt="" '
    || 'style="display:block;border-radius:8px"></td>'
    || '<td style="' || v_display || 'font-size:21px;font-weight:bold;line-height:1.2">Nic''s Sweet Spot</td>'
    || '<td style="text-align:right;line-height:1.3"><span style="font-size:12px;font-weight:bold;letter-spacing:.5px;'
    || 'color:#6E524C">' || case p_kind when 'receipt' then 'RECEIPT' when 'reminder' then 'REMINDER' else 'INVOICE' end
    || '</span><br><span style="' || v_display || 'font-size:22px;font-weight:bold">#' || v.id || '</span></td>'
    || '</tr></table></td></tr>'
    || '<tr><td style="padding:24px"><p style="margin:0 0 20px">Hi ' || private.html(v_first) || ',<br>' || v_intro || '</p>'
    || '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:24px;color:#3A2420"><tr>'
    || v_top || '</tr></table>'
    || '<table width="100%" cellpadding="0" cellspacing="0" style="color:#3A2420;font-size:16px">'
    || '<tr style="font-size:12px;letter-spacing:.5px;color:#6E524C">'
    || '<th style="padding:0 0 8px;border-bottom:2px solid #3A2420;text-align:left">ITEM</th>'
    || '<th style="padding:0 0 8px;border-bottom:2px solid #3A2420;text-align:right">AMOUNT</th></tr>' || v_rows
    || '<tr><td style="padding-top:14px;font-size:18px;font-weight:bold">'
    || case when p_kind = 'receipt' then 'Total paid' else 'Total due' end || '</td>'
    || '<td style="padding-top:10px;text-align:right;' || v_display || 'font-size:30px;font-weight:bold;line-height:1.2;'
    || 'color:' || case when p_kind = 'receipt' then '#1F5A47' else '#B4245D' end || '">' || v_total || '</td></tr></table>'
    || case when v_way_rows = '' then '' else v_box || '#FFF9F7;border:1px solid #EAD9D4">' || v_label || 'HOW TO PAY</div>'
      || '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0;color:#3A2420;'
      || 'font-size:16px">' || v_way_rows || '</table><div style="font-size:14px;color:#6E524C">Please put '
      || '<strong style="color:#3A2420">invoice #' || v.id || '</strong> in the note so Nic can match your payment.'
      || '</div></div>' end
    || case when v_pickup is null then '' else v_box || '#DDF0E8">' || v_label || 'PICKUP</div><strong>'
      || private.html(v_pickup) || '</strong></div>' end
    || case when v.note = '' or p_kind = 'receipt' then '' else v_box || '#FBE3EA">' || v_label || 'NOTE FROM NIC</div>'
      || replace(private.html(v.note), E'\n', '<br>') || '</div>' end
    || '</td></tr></table>'
    || '<p style="max-width:520px;margin:18px auto 0;font-family:''Nunito Sans'',Arial,sans-serif;font-size:13px;'
    || 'line-height:1.6;color:#6E524C;text-align:center">' || v_help
    || '<br><a href="https://nicssweetspot.com" style="color:#B4245D">nicssweetspot.com</a></p>'
    || '</td></tr></table></body></html>';

  return jsonb_build_object(
    'from', 'Nic''s Sweet Spot <orders@nicssweetspot.com>',
    'to', jsonb_build_array(v.customer_email),
    'reply_to', 'nicssweetspot@gmail.com',
    'subject', v_title || ' from Nic''s Sweet Spot',
    'text', v_text,
    'html', v_html);
end;
$$;

-- Loads one invoice and checks that this kind of email makes sense for it.
create function private.invoice_for_email(p_id bigint, p_kind text) returns public.invoices
language plpgsql security definer set search_path = '' as $$
declare
  v public.invoices;
begin
  select * into v from public.invoices where id = p_id for update;
  if not found or not coalesce(case p_kind
      when 'invoice' then v.status in ('draft', 'sent')
      when 'reminder' then v.status = 'sent'
      when 'receipt' then v.status = 'paid' end, false) then
    raise exception 'This invoice has changed. Open the page again.';
  end if;
  if p_kind <> 'receipt' and not exists (
      select 1 from public.invoice_settings where venmo <> '' or zelle <> '' or cash) then
    raise exception 'First choose how customers can pay, at the bottom of this page.';
  end if;
  return v;
end;
$$;

-- ---------- What the dashboard calls ----------

-- Creates an invoice, or changes one that isn't paid. Works out the total itself.
create function public.save_invoice(p_invoice jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  v_id bigint := (p_invoice ->> 'id')::bigint;
  v_order bigint := (p_invoice ->> 'order_id')::bigint;
  v_name text := btrim(regexp_replace(coalesce(p_invoice ->> 'customer_name', ''), '[[:cntrl:]]+', ' ', 'g'));
  v_email text := lower(btrim(coalesce(p_invoice ->> 'customer_email', '')));
  v_note text := btrim(replace(coalesce(p_invoice ->> 'note', ''), E'\r', ''));
  v_due date := (p_invoice ->> 'due_date')::date;
  v_item jsonb;
  v_items jsonb := '[]'::jsonb;
  v_label text;
  v_qty integer;
  v_price numeric;
  v_total numeric := 0;
begin
  perform private.require_staff();
  if char_length(v_name) not between 1 and 80 then
    raise exception 'Type the customer''s name.';
  end if;
  if char_length(v_email) > 120
    or v_email !~ '^[^[:space:][:cntrl:]@,;<>"()]+@[^[:space:][:cntrl:]@,;<>"()]+[.][^[:space:][:cntrl:]@,;<>"().]+$' then
    raise exception 'Check the customer''s email address.';
  end if;
  if char_length(v_note) > 400 then
    raise exception 'The note is too long.';
  end if;
  if v_due is null or v_due not between current_date - 366 and current_date + 732 then
    raise exception 'Check the due date.';
  end if;
  if jsonb_typeof(p_invoice -> 'items') is distinct from 'array'
    or jsonb_array_length(p_invoice -> 'items') not between 1 and 30 then
    raise exception 'Add at least one item.';
  end if;
  for v_item in select value from jsonb_array_elements(p_invoice -> 'items') loop
    v_label := btrim(regexp_replace(coalesce(v_item ->> 'name', ''), '[[:cntrl:]]+', ' ', 'g'));
    v_qty := (v_item ->> 'qty')::integer;
    v_price := round((v_item ->> 'price')::numeric, 2);
    if char_length(v_label) not between 1 and 120
      or v_qty is null or v_qty not between 1 and 500
      or v_price is null or v_price not between -10000 and 10000 then
      raise exception 'Check each item''s name, quantity and price.';
    end if;
    v_total := v_total + v_qty * v_price;
    v_items := v_items || jsonb_build_object('name', v_label, 'qty', v_qty, 'price', v_price);
  end loop;
  if v_total <= 0 or v_total > 100000 then
    raise exception 'The total has to be more than $0.';
  end if;

  if v_id is null then
    if v_order is not null and exists (select 1 from public.invoices where order_id = v_order) then
      raise exception 'Order #% already has an invoice.', v_order;
    end if;
    -- Orders and invoices share one run of numbers, so a number never means two things.
    v_id := coalesce(v_order, nextval(pg_get_serial_sequence('public.orders', 'id')));
    insert into public.invoices (id, order_id, customer_name, customer_email, items, total, note, due_date)
    values (v_id, v_order, v_name, v_email, v_items, v_total, v_note, v_due);
  else
    update public.invoices set customer_name = v_name, customer_email = v_email, items = v_items,
      total = v_total, note = v_note, due_date = v_due, changed = (sent_at is not null)
    where id = v_id and status in ('draft', 'sent');
    if not found then
      raise exception 'This invoice has changed. Open the page again.';
    end if;
  end if;
  return v_id;
end;
$$;

create function public.preview_invoice(p_id bigint, p_kind text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_staff();
  return private.invoice_email(private.invoice_for_email(p_id, p_kind), p_kind);
end;
$$;

create function public.send_invoice(p_id bigint, p_kind text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v public.invoices;
  v_key text;
  v_request bigint;
begin
  perform private.require_staff();
  v := private.invoice_for_email(p_id, p_kind);
  if v.email_kind = p_kind and v.email_status <> 'failed' and v.emailed_at > now() - interval '20 seconds' then
    raise exception 'That email was just sent.';
  end if;
  select decrypted_secret into v_key
    from vault.decrypted_secrets where name = 'resend_api_key';
  if v_key is null then
    raise exception 'Email isn''t set up, so nothing was sent.';
  end if;

  v_request := net.http_post(
    url := 'https://api.resend.com/emails',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || btrim(v_key),
      'Idempotency-Key', 'invoice-' || v.id || '-' || p_kind || '-' || extract(epoch from now())),
    body := private.invoice_email(v, p_kind),
    timeout_milliseconds := 10000);

  update public.invoices set
    email_kind = p_kind, email_status = 'sending', emailed_at = now(), email_request = v_request,
    status = case when p_kind = 'invoice' then 'sent' else status end,
    sent_at = case when p_kind = 'invoice' then now() else sent_at end,
    changed = case when p_kind = 'invoice' then false else changed end,
    reminded_at = case when p_kind = 'reminder' then now() else reminded_at end
  where id = p_id;
end;
$$;

-- Looks up whether Resend accepted the latest emails.
create function public.check_invoice_emails() returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_staff();
  update public.invoices i
    set email_status = case when r.status_code between 200 and 299 then 'sent' else 'failed' end
    from net._http_response r
    where i.email_status = 'sending' and r.id = i.email_request;
end;
$$;

create function public.pay_invoice(p_id bigint, p_with text, p_on date) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_staff();
  if p_on is null or p_on not between current_date - 732 and current_date + 1 then
    raise exception 'Check the date it was paid.';
  end if;
  update public.invoices set status = 'paid', paid_with = p_with, paid_on = p_on
    where id = p_id and status in ('draft', 'sent');
  if not found then
    raise exception 'This invoice has changed. Open the page again.';
  end if;
end;
$$;

-- Deletes an invoice nobody has seen. One that was sent is kept, marked cancelled.
create function public.cancel_invoice(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_staff();
  delete from public.invoices where id = p_id and status = 'draft' and sent_at is null;
  if not found then
    update public.invoices set status = 'cancelled' where id = p_id and status in ('draft', 'sent');
    if not found then
      raise exception 'This invoice has changed. Open the page again.';
    end if;
  end if;
end;
$$;

-- Undoes "paid" or "cancelled".
create function public.reopen_invoice(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_staff();
  update public.invoices set paid_on = null, paid_with = null,
    email_kind = null, email_status = null,
    status = case when sent_at is null then 'draft' else 'sent' end
  where id = p_id and status in ('paid', 'cancelled');
  if not found then
    raise exception 'This invoice has changed. Open the page again.';
  end if;
end;
$$;

revoke all on function private.require_staff(), private.html(text), private.dollars(numeric),
  private.email_fact(text, text), private.invoice_email(public.invoices, text), private.invoice_for_email(bigint, text)
  from public, anon, authenticated;
revoke all on function public.save_invoice(jsonb), public.preview_invoice(bigint, text),
  public.send_invoice(bigint, text), public.check_invoice_emails(), public.pay_invoice(bigint, text, date),
  public.cancel_invoice(bigint), public.reopen_invoice(bigint) from public, anon, authenticated;
grant execute on function public.save_invoice(jsonb), public.preview_invoice(bigint, text),
  public.send_invoice(bigint, text), public.check_invoice_emails(), public.pay_invoice(bigint, text, date),
  public.cancel_invoice(bigint), public.reopen_invoice(bigint) to authenticated;
