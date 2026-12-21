-- =====================================================================
-- MISSENT & REDIRECTION: articles received wrongly at an office, entered
-- every day by the office, and the all-India pincode list used to choose
-- the office they are redirected to.
-- Run once in Supabase -> SQL Editor AFTER schema.sql and module-access.sql.
-- Safe to run again. No existing data is changed.
--
--   Public link /missent/<division-link>: staff pick their office (HO / SO), the
--   date, and enter the articles, or "Nil" when there were none. Uses the
--   same division PIN as the Aadhaar link.
--
--   Who can see / correct: "Missent & Redirection" View / Edit in Users &
--   Access, plus the division admin. Superadmin uploads the pincode list
--   (Admin -> Pincode List); only office types PO and HO are kept.
-- =====================================================================
begin;

insert into public.modules (key, name, description, enabled, sort) values
  ('missent', 'Missent & Redirection', 'Missent articles entered daily by each office, and where they were redirected', true, 7)
on conflict (key) do update set name = excluded.name, description = excluded.description, enabled = true;

-- ---------- Pincode list ----------------------------------------------
-- A new file is loaded in parts as a batch that is not live; searches keep
-- using the old list until the whole file is in.
create table if not exists public.pin_batches (
  id           uuid primary key default gen_random_uuid(),
  live         boolean not null default false,
  file_name    text not null default '',
  row_count    int not null default 0,
  uploaded_at  timestamptz not null default now()
);
create unique index if not exists pin_batches_one_live on public.pin_batches (live) where live;

create table if not exists public.pin_offices (
  batch_id       uuid not null references public.pin_batches on delete cascade,
  office_name    text not null,
  pincode        text not null check (pincode ~ '^[1-9][0-9]{5}$'),
  office_type    text not null check (office_type in ('PO', 'HO')),
  delivery       boolean not null default true,
  division_name  text not null default '',
  circle_name    text not null default '',
  district       text not null default '',
  state_name     text not null default '',
  search         text generated always as (regexp_replace(lower(office_name), '[^a-z0-9]', '', 'g')) stored,
  primary key (batch_id, office_name, pincode)
);
create index if not exists pin_offices_pin_idx on public.pin_offices (batch_id, pincode);

-- ---------- Daily entries ---------------------------------------------
-- One row per office and day it was updated. A day without articles = Nil.
create table if not exists public.missent_days (
  id            uuid primary key default gen_random_uuid(),
  division_id   uuid not null references public.divisions on delete cascade,
  office_ref    uuid not null references public.offices on delete cascade,
  entry_date    date not null,
  submitted_by  text,
  updated_at    timestamptz not null default now(),
  unique (office_ref, entry_date)
);
create index if not exists missent_days_div_idx on public.missent_days (division_id, entry_date);

create table if not exists public.missent_articles (
  id               uuid primary key default gen_random_uuid(),
  day_id           uuid not null references public.missent_days on delete cascade,
  division_id      uuid not null references public.divisions on delete cascade,
  office_ref       uuid not null references public.offices on delete cascade,
  entry_date       date not null,
  article_no       text not null check (article_no ~ '^[A-Z]{2}[0-9]{9}[A-Z]{2}$'),
  article_pincode  text not null default '',   -- as written on the article; '' = none
  to_office        text not null,              -- copied from the pincode list, so a new list never changes old entries
  to_pincode       text not null,
  to_division      text not null default '',
  area             text not null default '',   -- village / B.O / street, optional
  reason           text not null,
  submitted_by     text,
  created_at       timestamptz not null default now(),
  unique (day_id, article_no)
);
create index if not exists missent_articles_div_idx on public.missent_articles (division_id, entry_date);

-- Optional photo of the article. The picture itself is in Storage (bucket "missent",
-- file <date>/<division>/<article id>.jpg), not in the database.
alter table public.missent_articles add column if not exists photo boolean not null default false;
alter table public.missent_articles add column if not exists photo_until timestamptz;   -- the entry link may add / remove this photo until then

-- Removing the last article makes the office "not updated" again, never a false Nil.
create or replace function public.missent_day_cleanup() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from missent_days d where d.id = old.day_id and not exists (select 1 from missent_articles a where a.day_id = d.id);
  return null;
end $$;
drop trigger if exists missent_day_cleanup on public.missent_articles;
create trigger missent_day_cleanup after delete on public.missent_articles
  for each row execute function public.missent_day_cleanup();

-- ---------- Security rules --------------------------------------------
-- No insert / update policy: data comes in only through the functions below.
alter table public.pin_batches      enable row level security;
alter table public.pin_offices      enable row level security;
alter table public.missent_days     enable row level security;
alter table public.missent_articles enable row level security;
drop policy if exists pin_batches_read        on public.pin_batches;
drop policy if exists missent_days_read       on public.missent_days;
drop policy if exists missent_articles_read   on public.missent_articles;
create policy pin_batches_read      on public.pin_batches      for select to authenticated using (true);
create policy missent_days_read     on public.missent_days     for select to authenticated using (public.can_view_module(division_id, 'missent'));
create policy missent_articles_read on public.missent_articles for select to authenticated using (public.can_view_module(division_id, 'missent'));

-- ---------- Pincode list: upload (superadmin) and search ---------------
create or replace function public.pin_upload_start(p_file text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not public.is_superadmin() then raise exception 'Only the superadmin can upload the pincode list'; end if;
  delete from pin_batches where not live;   -- left over from an upload that was cut off
  insert into pin_batches (file_name) values (left(coalesce(p_file, ''), 200)) returning id into v_id;
  return v_id;
end $$;

create or replace function public.pin_upload_rows(p_batch uuid, p_rows jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare v_n int;
begin
  if not public.is_superadmin() then raise exception 'Only the superadmin can upload the pincode list'; end if;
  if not exists (select 1 from pin_batches where id = p_batch and not live) then raise exception 'This upload was cancelled. Start again.'; end if;
  insert into pin_offices (batch_id, office_name, pincode, office_type, delivery, division_name, circle_name, district, state_name)
  select p_batch, btrim(r.office_name), r.pincode, r.office_type, coalesce(r.delivery, true), coalesce(r.division_name, ''),
         coalesce(r.circle_name, ''), coalesce(r.district, ''), coalesce(r.state_name, '')
  from jsonb_to_recordset(p_rows) as r(office_name text, pincode text, office_type text, delivery boolean, division_name text, circle_name text, district text, state_name text)
  where r.office_type in ('PO', 'HO')
  on conflict do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

create or replace function public.pin_upload_finish(p_batch uuid, p_expected int) returns int
language plpgsql security definer set search_path = public as $$
declare v_n int;
begin
  if not public.is_superadmin() then raise exception 'Only the superadmin can upload the pincode list'; end if;
  select count(*) into v_n from pin_offices where batch_id = p_batch;
  if v_n = 0 or v_n <> p_expected then raise exception 'Only % of % offices were saved. Upload the file again.', v_n, p_expected; end if;
  delete from pin_batches where id <> p_batch;
  update pin_batches set live = true, row_count = v_n, uploaded_at = now() where id = p_batch;
  return v_n;
end $$;

-- Search by pincode or office name (PO / HO only). Names starting with the text come first,
-- then offices near p_near (the pincode of the office that is entering).
create or replace function public.pin_office_search(p_q text, p_near text default '')
returns table (office_name text, pincode text, office_type text, delivery boolean, division_name text, state_name text)
language sql stable security definer set search_path = public as $$
  with q as (select regexp_replace(lower(coalesce(p_q, '')), '[^a-z0-9]', '', 'g') as t)
  select o.office_name, o.pincode, o.office_type, o.delivery, o.division_name, o.state_name
  from q, pin_offices o join pin_batches b on b.id = o.batch_id and b.live
  where length(q.t) >= 2
    and case when q.t ~ '^[0-9]+$' then o.pincode like q.t || '%' else o.search like '%' || q.t || '%' end
  order by (q.t ~ '^[0-9]+$' or o.search like q.t || '%') desc,
           (left(o.pincode, 3) = left(p_near, 3)) desc, (left(o.pincode, 2) = left(p_near, 2)) desc,
           o.office_type, o.delivery desc, o.office_name, o.pincode
  limit 30
$$;

-- ---------- Daily entry (public link, no login) ------------------------

-- Checks office, date and PIN; returns the division. People with Edit on the
-- module need no PIN and can also correct days older than a week.
create or replace function public.missent_check(p_office uuid, p_date date, p_pin text) returns uuid
language plpgsql stable security definer set search_path = public as $$
declare v_div uuid; v_pin text; v_edit boolean;
begin
  select o.division_id, p.entry_pin into v_div, v_pin
  from offices o left join division_pins p on p.division_id = o.division_id
  where o.id = p_office and o.active and upper(btrim(o.office_type)) in ('HPO', 'SPO');
  if v_div is null then raise exception 'Office not found'; end if;
  v_edit := public.can_edit_module(v_div, 'missent');
  if not v_edit and coalesce(v_pin, '') <> '' and coalesce(p_pin, '') <> v_pin then
    raise exception 'Wrong PIN. Ask your division admin for the PIN.';
  end if;
  if p_date is null or p_date > today_ist() then raise exception 'Date cannot be in the future'; end if;
  if not v_edit and p_date < today_ist() - 7 then raise exception 'Date must be today or within the last 7 days'; end if;
  return v_div;
end $$;

-- Postal article number: 2 letters, 8 digits + check digit, 2 letters (e.g. ET910267382IN).
create or replace function public.article_no_ok(a text) returns boolean
language sql immutable as $$
  select case when a !~ '^[A-Z]{2}[0-9]{9}[A-Z]{2}$' then false else
    substr(a, 11, 1)::int = (select case 11 - sum(substr(a, 2 + i::int, 1)::int * w) % 11 when 10 then 0 when 11 then 5 else 11 - sum(substr(a, 2 + i::int, 1)::int * w) % 11 end
                             from unnest(array[8, 6, 4, 2, 3, 5, 9, 7]) with ordinality as t(w, i)) end
$$;

-- Adds articles to the office's day. Several users of one office can add; nothing already saved is replaced.
create or replace function public.missent_add(p_office uuid, p_date date, p_articles jsonb, p_name text default null, p_pin text default null)
returns int
language plpgsql security definer set search_path = public as $$
declare
  v_div uuid := missent_check(p_office, p_date, p_pin);
  v_day uuid; v_name text := left(nullif(btrim(p_name), ''), 80);
  r record; v_no text; v_to pin_offices; v_n int := 0;
begin
  if jsonb_typeof(p_articles) is distinct from 'array' or jsonb_array_length(p_articles) = 0 then raise exception 'Enter at least one article number'; end if;
  if jsonb_array_length(p_articles) > 300 then raise exception 'Save up to 300 articles at a time'; end if;

  insert into missent_days (division_id, office_ref, entry_date, submitted_by) values (v_div, p_office, p_date, v_name)
  on conflict (office_ref, entry_date) do update set submitted_by = coalesce(excluded.submitted_by, missent_days.submitted_by), updated_at = now()
  returning id into v_day;

  for r in select * from jsonb_to_recordset(p_articles) as x(article_no text, article_pincode text, to_office text, to_pincode text, area text, reason text) loop
    v_no := upper(regexp_replace(coalesce(r.article_no, ''), '\s', '', 'g'));
    if not coalesce(article_no_ok(v_no), false) then raise exception 'Article number % is not correct', v_no; end if;
    if coalesce(r.article_pincode, '') !~ '^([1-9][0-9]{5})?$' then raise exception 'Pincode on the article must have 6 digits'; end if;
    if coalesce(btrim(r.reason), '') = '' then raise exception 'Enter the reason'; end if;
    select o.* into v_to from pin_offices o join pin_batches b on b.id = o.batch_id and b.live
      where o.office_name = r.to_office and o.pincode = r.to_pincode;
    if not found then raise exception 'Select the redirected office from the list'; end if;
    insert into missent_articles (day_id, division_id, office_ref, entry_date, article_no, article_pincode, to_office, to_pincode, to_division, area, reason, submitted_by)
    values (v_day, v_div, p_office, p_date, v_no, coalesce(r.article_pincode, ''), v_to.office_name, v_to.pincode, v_to.division_name,
            left(btrim(coalesce(r.area, '')), 150), left(btrim(r.reason), 100), v_name)
    on conflict (day_id, article_no) do nothing;
    if not found then raise exception 'Article % is already entered for this day', v_no; end if;
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

-- "No missent articles today".
create or replace function public.missent_nil(p_office uuid, p_date date, p_name text default null, p_pin text default null)
returns boolean
language plpgsql security definer set search_path = public as $$
declare v_div uuid := missent_check(p_office, p_date, p_pin);
begin
  if exists (select 1 from missent_articles where office_ref = p_office and entry_date = p_date) then
    raise exception 'Articles are already entered for this day. Remove them first to mark it Nil.';
  end if;
  insert into missent_days (division_id, office_ref, entry_date, submitted_by) values (v_div, p_office, p_date, left(nullif(btrim(p_name), ''), 80))
  on conflict (office_ref, entry_date) do update set updated_at = now();
  return true;
end $$;

create or replace function public.missent_remove(p_id uuid, p_pin text default null) returns boolean
language plpgsql security definer set search_path = public as $$
declare v missent_articles; v_div uuid;
begin
  select * into v from missent_articles where id = p_id;
  if not found then return false; end if;
  -- Edit users can also remove entries of an office that has since been closed.
  if not public.can_edit_module(v.division_id, 'missent') then v_div := missent_check(v.office_ref, v.entry_date, p_pin); end if;
  delete from missent_articles where id = p_id;
  return true;
end $$;

-- What one office entered for one day (null = not updated).
create or replace function public.missent_get(p_office uuid, p_date date) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('submitted_by', d.submitted_by, 'updated_at', d.updated_at, 'articles', coalesce((
    select json_agg(json_build_object('id', a.id, 'article_no', a.article_no, 'article_pincode', a.article_pincode, 'to_office', a.to_office,
             'to_pincode', a.to_pincode, 'area', a.area, 'reason', a.reason, 'photo', a.photo) order by a.created_at, a.article_no)
    from missent_articles a where a.day_id = d.id), '[]'::json))
  from missent_days d where d.office_ref = p_office and d.entry_date = p_date
$$;

-- Every HO / SO of a division with its status on a date (counts only).
create or replace function public.missent_status(p_division uuid, p_date date)
returns table (id uuid, sub_division text, office_id text, office_name text, office_pincode text,
               updated boolean, updated_at timestamptz, articles bigint, last_date date)
language sql stable security definer set search_path = public as $$
  select o.id, o.sub_division, o.office_id, o.office_name, o.office_pincode, d.id is not null, d.updated_at,
         (select count(*) from missent_articles a where a.day_id = d.id),
         (select max(l.entry_date) from missent_days l where l.office_ref = o.id)
  from offices o left join missent_days d on d.office_ref = o.id and d.entry_date = p_date
  where o.division_id = p_division and o.active and upper(btrim(o.office_type)) in ('HPO', 'SPO')
  order by o.sub_division, o.office_name, o.id
$$;

-- ---------- Photos of articles ----------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('missent', 'missent', false, 1048576, array['image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.missent_photo_path(a public.missent_articles) returns text
language sql immutable as $$ select to_char(a.entry_date, 'YYYY-MM-DD') || '/' || a.division_id || '/' || a.id || '.jpg' $$;

-- Opens one article's photo for 10 minutes to the entry link (after the PIN and date checks) and returns its file name.
create or replace function public.missent_photo_start(p_id uuid, p_pin text default null) returns text
language plpgsql security definer set search_path = public as $$
declare v missent_articles;
begin
  select * into v from missent_articles where id = p_id;
  if not found then raise exception 'Article not found'; end if;
  if not public.can_edit_module(v.division_id, 'missent') then perform missent_check(v.office_ref, v.entry_date, p_pin); end if;
  update missent_articles set photo_until = now() + interval '10 minutes' where id = p_id;
  return missent_photo_path(v);
end $$;

-- After adding or removing the file: notes whether the article has a photo.
create or replace function public.missent_photo_done(p_id uuid) returns boolean
language sql volatile security definer set search_path = public as $$
  update missent_articles a set photo_until = null,
    photo = exists (select 1 from storage.objects o where o.bucket_id = 'missent' and o.name = missent_photo_path(a))
  where a.id = p_id returning a.photo
$$;

-- Who may do what with a photo file. Superadmin: everything, also files whose article was deleted.
create or replace function public.missent_photo_can(p_name text, p_action text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare v missent_articles;
begin
  if public.is_superadmin() then return true; end if;
  if p_name !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}/[0-9a-f-]{36}/[0-9a-f-]{36}[.]jpg$' then return false; end if;
  select * into v from missent_articles where id = left(split_part(p_name, '/', 3), 36)::uuid;
  if not found or missent_photo_path(v) <> p_name then return false; end if;
  return coalesce(v.photo_until > now(), false)
      or (case when p_action = 'view' then public.can_view_module(v.division_id, 'missent') else public.can_edit_module(v.division_id, 'missent') end);
end $$;

drop policy if exists missent_photo_read   on storage.objects;
drop policy if exists missent_photo_insert on storage.objects;
drop policy if exists missent_photo_delete on storage.objects;
create policy missent_photo_read   on storage.objects for select to anon, authenticated using (bucket_id = 'missent' and public.missent_photo_can(name, 'view'));
create policy missent_photo_insert on storage.objects for insert to anon, authenticated with check (bucket_id = 'missent' and public.missent_photo_can(name, 'edit'));
create policy missent_photo_delete on storage.objects for delete to anon, authenticated using (bucket_id = 'missent' and public.missent_photo_can(name, 'edit'));

-- Superadmin: after deleting photo files of a period, unmark the articles whose file is gone. p_division null = all divisions.
create or replace function public.missent_photos_cleared(p_from date, p_to date, p_division uuid default null) returns int
language plpgsql security definer set search_path = public as $$
declare v_n int;
begin
  if not public.is_superadmin() then raise exception 'Only the superadmin can clear photos'; end if;
  update missent_articles a set photo = false
  where a.photo and a.entry_date between p_from and p_to and (p_division is null or a.division_id = p_division)
    and not exists (select 1 from storage.objects o where o.bucket_id = 'missent' and o.name = missent_photo_path(a));
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- ---------- Access ---------------------------------------------------
revoke all on public.pin_batches, public.pin_offices, public.missent_days, public.missent_articles from anon, authenticated;
grant select on public.pin_batches, public.missent_days, public.missent_articles to authenticated;
grant all on public.pin_batches, public.pin_offices, public.missent_days, public.missent_articles to service_role;

revoke execute on function public.missent_check(uuid, date, text), public.missent_day_cleanup() from public, anon, authenticated;
revoke execute on function public.pin_upload_start(text), public.pin_upload_rows(uuid, jsonb), public.pin_upload_finish(uuid, int) from public, anon;
grant execute on function public.pin_upload_start(text), public.pin_upload_rows(uuid, jsonb), public.pin_upload_finish(uuid, int) to authenticated;
revoke execute on function public.missent_photos_cleared(date, date, uuid) from public, anon;
grant execute on function public.missent_photos_cleared(date, date, uuid) to authenticated;
grant execute on function public.missent_photo_start(uuid, text), public.missent_photo_done(uuid), public.missent_photo_can(text, text) to anon, authenticated;
grant execute on function public.pin_office_search(text, text), public.missent_add(uuid, date, jsonb, text, text), public.missent_nil(uuid, date, text, text),
  public.missent_remove(uuid, text), public.missent_get(uuid, date), public.missent_status(uuid, date) to anon, authenticated;

commit;
notify pgrst, 'reload schema';
