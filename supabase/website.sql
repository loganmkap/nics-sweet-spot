-- Lets Nic change the banner, headline and gallery from the dashboard. Run after menu-treats.sql.
-- Gallery uploads share the menu-photos Storage bucket.

create table public.site_text (
  id boolean primary key default true check (id), -- only ever one row
  announcement text not null default '' check (char_length(announcement) <= 160),
  headline text not null check (char_length(btrim(headline)) between 1 and 90)
);
insert into public.site_text (announcement, headline) values (
  'Now booking Valentine''s Day cookie orders — reserve your pickup date early!',
  'Hand-decorated cookies for every celebration.');

create table public.gallery_photos (
  id uuid primary key default gen_random_uuid(),
  photo text not null check (photo ~ '^(images|uploads)/[a-z0-9-]+[.]jpg$'),
  tag text not null check (tag = btrim(tag) and char_length(tag) between 1 and 30 and lower(tag) <> 'all'),
  alt text not null default '' check (char_length(alt) <= 120),
  sort integer not null
);
insert into public.gallery_photos (photo, tag, alt, sort) values
  ('images/fall-sunflowers.jpg', 'Fall', 'Sunflower and leaf cookies', 1),
  ('images/halloween-platter.jpg', 'Halloween', 'Halloween platter with pumpkins, ghosts and bats', 2),
  ('images/christmas-plate.jpg', 'Christmas', 'Christmas tree, Santa and candy cane cookies', 3),
  ('images/valentine-hearts.jpg', 'Valentine''s', 'Valentine heart cookies', 4),
  ('images/patriotic-stars.jpg', 'Patriotic', 'Red, white and blue star cookies', 5),
  ('images/easter-bunnies.jpg', 'Easter', 'Easter bunny cookies with sprinkles', 6),
  ('images/fall-turkeys.jpg', 'Fall', 'Turkey cookies', 7),
  ('images/christmas-trio.jpg', 'Christmas', 'Wreath, candy cane and gingerbread cookies', 8),
  ('images/valentine-amore.jpg', 'Valentine''s', 'Conversation heart and lips cookies', 9),
  ('images/patriotic-flags.jpg', 'Patriotic', 'Flag and heart cookies on a Constitution platter', 10),
  ('images/halloween-box.jpg', 'Halloween', 'Halloween cookie box', 11),
  ('images/easter-crosses.jpg', 'Easter', 'Cross and heart cookies', 12);

alter table public.site_text enable row level security;
alter table public.gallery_photos enable row level security;
revoke all on public.site_text, public.gallery_photos from public, anon, authenticated;
grant select on public.site_text, public.gallery_photos to anon, authenticated;
grant update (announcement, headline) on public.site_text to authenticated;
grant insert (photo, tag, alt, sort), update (tag, alt, sort), delete on public.gallery_photos to authenticated;

create policy "Everyone sees the site text" on public.site_text
  for select to anon, authenticated using (true);
create policy "Everyone sees the gallery" on public.gallery_photos
  for select to anon, authenticated using (true);
create policy "Staff update the site text" on public.site_text
  for update to authenticated
  using (exists (select 1 from public.staff s where s.user_id = (select auth.uid())))
  with check (exists (select 1 from public.staff s where s.user_id = (select auth.uid())));
create policy "Staff add gallery photos" on public.gallery_photos
  for insert to authenticated
  with check (exists (select 1 from public.staff s where s.user_id = (select auth.uid())));
create policy "Staff update gallery photos" on public.gallery_photos
  for update to authenticated
  using (exists (select 1 from public.staff s where s.user_id = (select auth.uid())))
  with check (exists (select 1 from public.staff s where s.user_id = (select auth.uid())));
create policy "Staff remove gallery photos" on public.gallery_photos
  for delete to authenticated
  using (exists (select 1 from public.staff s where s.user_id = (select auth.uid())));
