-- Shared pieces of the emails the website sends. Run before order-alerts.sql.
-- Email apps only understand simple HTML, so everything is tables with the styles written in.

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- Makes text safe to put in an email.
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

revoke all on function private.html(text), private.dollars(numeric), private.email_fact(text, text)
  from public, anon, authenticated;

-- A colored box with a small heading. p_html must already be safe HTML.
create function private.email_box(p_label text, p_html text, p_color text) returns text
language sql immutable set search_path = '' as $$
  select '<div style="margin-top:20px;padding:16px 18px;border-radius:14px;background:' || p_color || '">'
    || '<div style="font-size:12px;font-weight:bold;letter-spacing:.5px;color:#6E524C">' || upper(p_label) || '</div>'
    || p_html || '</div>';
$$;

-- The list of treats in an order, with the estimated total under it.
create function private.email_items(p_items jsonb, p_total numeric) returns text
language sql immutable set search_path = '' as $$
  select '<table width="100%" cellpadding="0" cellspacing="0" style="color:#3A2420;font-size:16px">'
    || '<tr style="font-size:12px;letter-spacing:.5px;color:#6E524C">'
    || '<th style="padding:0 0 8px;border-bottom:2px solid #3A2420;text-align:left">ITEM</th>'
    || '<th style="padding:0 0 8px;border-bottom:2px solid #3A2420;text-align:right">AMOUNT</th></tr>'
    || string_agg('<tr><td style="padding:12px 12px 12px 0;border-bottom:1px solid #F3E7E3;word-break:break-word">'
      || '<strong>' || private.html(i ->> 'name') || case when i ->> 'unit' = 'dozen' then ' (dozen)' else '' end
      || '</strong><br><span style="font-size:14px;color:#6E524C">' || (i ->> 'qty')::integer || ' &times; '
      || private.dollars((i ->> 'price')::numeric) || '</span></td>'
      || '<td style="padding:12px 0;border-bottom:1px solid #F3E7E3;text-align:right;vertical-align:top;'
      || 'font-weight:bold;white-space:nowrap">'
      || private.dollars((i ->> 'qty')::numeric * (i ->> 'price')::numeric) || '</td></tr>', '' order by n)
    || '<tr><td style="padding-top:14px;font-size:18px;font-weight:bold">Estimated total</td>'
    || '<td style="padding-top:10px;text-align:right;font-family:Fredoka,''Trebuchet MS'',Arial,sans-serif;'
    || 'font-size:30px;font-weight:bold;line-height:1.2;color:#B4245D">' || private.dollars(p_total) || '</td></tr></table>'
  from jsonb_array_elements(p_items) with ordinality t(i, n);
$$;

-- The page around an order email: logo, name and order number on top, small print below.
-- p_inbox shows next to the subject in the inbox. p_body and p_foot must already be safe HTML.
create function private.email_page(p_title text, p_badge text, p_number bigint, p_inbox text, p_body text, p_foot text)
returns text
language sql immutable set search_path = '' as $$
  select '<!doctype html><html lang="en"><head><meta charset="utf-8">'
    || '<meta name="viewport" content="width=device-width, initial-scale=1">'
    || '<meta name="color-scheme" content="light"><title>' || private.html(p_title) || '</title></head>'
    || '<body style="margin:0;padding:0;background:#F4EEEC">'
    || '<div style="display:none;max-height:0;overflow:hidden">' || private.html(p_inbox) || '</div>'
    || '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F4EEEC">'
    || '<tr><td align="center" style="padding:24px 12px">'
    || '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;'
    || 'background:#FFFFFF;border-radius:22px;font-family:''Nunito Sans'',Arial,sans-serif;font-size:16px;'
    || 'line-height:1.5;color:#3A2420;text-align:left">'
    || '<tr><td style="padding:22px 24px;border-bottom:1px solid #F3E7E3">'
    || '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="color:#3A2420"><tr>'
    || '<td width="68"><img src="https://nicssweetspot.com/images/apple-touch-icon.png" width="56" height="56" alt="" '
    || 'style="display:block;border-radius:8px"></td>'
    || '<td style="font-family:Fredoka,''Trebuchet MS'',Arial,sans-serif;font-size:21px;font-weight:bold;line-height:1.2">'
    || 'Nic''s Sweet Spot</td><td style="text-align:right;line-height:1.3"><span style="font-size:12px;font-weight:bold;'
    || 'letter-spacing:.5px;color:#6E524C">' || upper(p_badge) || '</span><br><span style="font-family:Fredoka,'
    || '''Trebuchet MS'',Arial,sans-serif;font-size:22px;font-weight:bold">#' || p_number || '</span></td>'
    || '</tr></table></td></tr><tr><td style="padding:24px">' || p_body || '</td></tr></table>'
    || '<p style="max-width:520px;margin:18px auto 0;font-family:''Nunito Sans'',Arial,sans-serif;font-size:13px;'
    || 'line-height:1.6;color:#6E524C;text-align:center">' || p_foot || '</p></td></tr></table></body></html>';
$$;

revoke all on function private.email_box(text, text, text), private.email_items(jsonb, numeric),
  private.email_page(text, text, bigint, text, text, text) from public, anon, authenticated;
