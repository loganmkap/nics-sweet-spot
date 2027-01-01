-- Lets Nic add, edit and remove treats, with photos, from the dashboard.
-- Run after site-editing.sql.

alter table public.menu_items
  alter column id set default 'treat-' || gen_random_uuid(),
  add column description text not null default '',
  add column photo text not null default '', -- images/... is part of the site, uploads/... is in Storage
  add column step integer not null default 1 check (step between 1 and 100);

update public.menu_items m set description = v.description, photo = v.photo, step = v.step
from (values
  ('sugar', 'Hand-iced in any theme — holidays, birthdays, showers and game days.', 'images/christmas-plate.jpg', 1),
  ('chip', 'Soft-baked classics, loaded with chocolate chips.', 'images/chocolate-chip.jpg', 1),
  ('cupcakes', 'Frosted and decorated to match your party colors.', '', 1),
  ('favors', 'Individually bagged and tied with ribbon — perfect for classrooms.', 'images/party-favors.jpg', 6),
  ('tray', 'A mix of decorated and drop cookies for parties and showers.', 'images/cookie-tray.jpg', 1),
  ('box', 'A box of decorated cookies themed to the season''s holiday.', 'images/halloween-box.jpg', 1)
) v (id, description, photo, step) where m.id = v.id;

alter table public.menu_items
  add check (name = btrim(name) and char_length(name) between 1 and 60 and name !~ '[[:cntrl:]]'),
  add check (char_length(description) <= 200),
  add check (unit in ('dozen', 'each', 'tray', 'box')),
  add check (photo ~ '^((images|uploads)/[a-z0-9-]+[.]jpg)?$');
create unique index menu_items_name on public.menu_items (lower(name));

grant insert (name, description, unit, price, photo, sort),
  update (name, description, unit, photo), delete on public.menu_items to authenticated;
create policy "Staff add treats" on public.menu_items
  for insert to authenticated
  with check (exists (select 1 from public.staff s where s.user_id = (select auth.uid())));
create policy "Staff remove treats" on public.menu_items
  for delete to authenticated
  using (exists (select 1 from public.staff s where s.user_id = (select auth.uid())));

-- Photos: anyone can see them, only staff can add or remove them.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('menu-photos', 'menu-photos', true, 2097152, array['image/jpeg']);
create policy "Staff list menu photos" on storage.objects
  for select to authenticated using (bucket_id = 'menu-photos'
    and exists (select 1 from public.staff s where s.user_id = (select auth.uid())));
create policy "Staff add menu photos" on storage.objects
  for insert to authenticated with check (bucket_id = 'menu-photos'
    and exists (select 1 from public.staff s where s.user_id = (select auth.uid())));
create policy "Staff remove menu photos" on storage.objects
  for delete to authenticated using (bucket_id = 'menu-photos'
    and exists (select 1 from public.staff s where s.user_id = (select auth.uid())));
