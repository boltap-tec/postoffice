-- =====================================================================
-- AREA DIRECTORY (Area Data Collection for the PIN Code Directory)
-- Run once in Supabase -> SQL Editor AFTER schema.sql and module-access.sql.
-- Safe to run again.
--
--   Public link /area/<division-link>: anyone picks Sub Division -> HO / SO / BO
--   -> office, and sends the areas, streets, villages and addressees (firms,
--   schools, banks...) that office delivers to. Nothing is published until a
--   division user approves it.
--
--   Who approves: users with Edit (or Admin) on "Area Directory" in Users & Access,
--   plus the division admin. Module admins / the division admin set the contact
--   person shown on the public page and can close the link.
-- =====================================================================

insert into public.modules (key, name, description, enabled, sort) values
  ('area', 'Area Directory', 'Areas, streets, villages and addressees of each office for the PIN Code Directory', true, 4)
on conflict (key) do update set name = excluded.name, description = excluded.description, enabled = true;

-- One row per division: is the public link open, and who to contact for queries.
create table if not exists public.area_settings (
  division_id          uuid primary key references public.divisions on delete cascade,
  is_open              boolean not null default true,
  contact_name         text not null default '',
  contact_designation  text not null default '',
  contact_mobile       text not null default '',
  note                 text not null default '',   -- short message shown on the first page
  updated_at           timestamptz not null default now()
);

create table if not exists public.area_entries (
  id            uuid primary key default gen_random_uuid(),
  division_id   uuid not null references public.divisions on delete cascade,
  office_ref    uuid not null references public.offices on delete cascade,
  kind          text not null default 'area' check (kind in ('area', 'addressee')),  -- area/street/village or addressee/firm
  name          text not null check (char_length(btrim(name)) between 2 and 150),
  beat_no       text not null default '',
  status        text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  replaces      uuid references public.area_entries on delete cascade,  -- a suggested correction of an approved entry
  submitted_by  text,
  client_token  text,          -- the phone that sent it (lets the sender edit / withdraw; never shown)
  source        text not null default 'public' check (source in ('public', 'admin')),
  review_note   text not null default '',
  reviewed_by   uuid references public.profiles on delete set null,
  reviewed_at   timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists area_entries_div_idx    on public.area_entries (division_id, status);
create index if not exists area_entries_office_idx on public.area_entries (office_ref, status);
create index if not exists area_entries_token_idx  on public.area_entries (client_token) where client_token is not null;
-- The same name cannot be listed twice for one office (corrections excluded).
create unique index if not exists area_entries_uniq on public.area_entries (office_ref, kind, lower(btrim(name)))
  where status <> 'rejected' and replaces is null;

-- Division always comes from the office (cannot be spoofed).
create or replace function public.area_entry_defaults() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  select division_id into new.division_id from offices where id = new.office_ref;
  new.name := regexp_replace(btrim(new.name), '\s+', ' ', 'g');
  new.beat_no := left(btrim(coalesce(new.beat_no, '')), 10);
  if tg_op = 'UPDATE' then new.updated_at := now(); end if;
  return new;
end $$;
drop trigger if exists area_entry_defaults on public.area_entries;
create trigger area_entry_defaults before insert or update on public.area_entries
  for each row execute function public.area_entry_defaults();

-- ---------- Security rules -------------------------------------------
alter table public.area_settings enable row level security;
alter table public.area_entries  enable row level security;

drop policy if exists area_settings_read  on public.area_settings;
drop policy if exists area_settings_write on public.area_settings;
create policy area_settings_read  on public.area_settings for select to authenticated
  using (public.can_view_module(division_id, 'area'));
create policy area_settings_write on public.area_settings for all to authenticated
  using (public.module_level(division_id, 'area') >= 3) with check (public.module_level(division_id, 'area') >= 3);

-- View = read, Edit = approve / add / change / delete.
drop policy if exists area_entries_read   on public.area_entries;
drop policy if exists area_entries_insert on public.area_entries;
drop policy if exists area_entries_update on public.area_entries;
drop policy if exists area_entries_delete on public.area_entries;
create policy area_entries_read   on public.area_entries for select to authenticated using (public.can_view_module(division_id, 'area'));
create policy area_entries_insert on public.area_entries for insert to authenticated with check (public.can_edit_module(division_id, 'area'));
create policy area_entries_update on public.area_entries for update to authenticated
  using (public.can_edit_module(division_id, 'area')) with check (public.can_edit_module(division_id, 'area'));
create policy area_entries_delete on public.area_entries for delete to authenticated using (public.can_edit_module(division_id, 'area'));

-- ---------- Public functions (the /area/<link> page, no login) --------

-- Offices that deliver mail: Head, Sub and Branch Post Offices.
create or replace function public.area_office_category(t text) returns text
language sql immutable as $$
  select case upper(btrim(coalesce(t, '')))
    when 'HPO' then 'HO' when 'HO' then 'HO' when 'GPO' then 'HO'
    when 'SPO' then 'SO' when 'SO' then 'SO'
    when 'BPO' then 'BO' when 'BO' then 'BO'
    else null end
$$;

create or replace function public.area_public(p_slug text)
returns table (id uuid, name text, slug text, is_open boolean,
               contact_name text, contact_designation text, contact_mobile text, note text)
language sql stable security definer set search_path = public as $$
  select d.id, d.name, d.slug, coalesce(s.is_open, true),
         coalesce(s.contact_name, ''), coalesce(s.contact_designation, ''), coalesce(s.contact_mobile, ''), coalesce(s.note, '')
  from divisions d left join area_settings s on s.division_id = d.id
  where d.slug = lower(p_slug)
$$;

-- Every delivery office of a division with its listed / awaiting counts.
create or replace function public.area_offices(p_division uuid)
returns table (id uuid, office_name text, category text, office_pincode text, sub_division text,
               sub_office_name text, head_office_name text, approved bigint, pending bigint)
language sql stable security definer set search_path = public as $$
  select o.id, o.office_name, area_office_category(o.office_type), o.office_pincode, o.sub_division,
         o.sub_office_name, o.head_office_name,
         count(e.id) filter (where e.status = 'approved' and e.replaces is null),
         count(e.id) filter (where e.status = 'pending')
  from offices o
  left join area_entries e on e.office_ref = o.id
  where o.division_id = p_division and o.active and area_office_category(o.office_type) is not null
  group by o.id
  order by o.sub_division, o.office_name
$$;

-- Entries of one office: approved and awaiting ones, plus anything this phone sent.
create or replace function public.area_office_entries(p_office uuid, p_token text default null)
returns table (id uuid, kind text, name text, beat_no text, status text, replaces uuid, mine boolean, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select e.id, e.kind, e.name, e.beat_no, e.status, e.replaces,
         coalesce(p_token, '') <> '' and e.client_token = p_token, e.created_at
  from area_entries e
  where e.office_ref = p_office
    and (e.status <> 'rejected' or (coalesce(p_token, '') <> '' and e.client_token = p_token))
  order by (e.status = 'approved'), e.name
$$;

-- Send a new entry, or a correction.
--   p_replaces = an entry this phone sent that is still awaiting: it is changed in place.
--   p_replaces = an approved entry: a correction is sent for approval (the original stays until approved).
create or replace function public.area_submit(
  p_office uuid, p_kind text, p_name text, p_beat text default '', p_by text default null,
  p_token text default null, p_replaces uuid default null)
returns json
language plpgsql security definer set search_path = public as $$
declare
  v_div uuid; v_open boolean; v_name text; v_old area_entries; v_id uuid; v_today int;
begin
  select o.division_id, coalesce(s.is_open, true) into v_div, v_open
  from offices o left join area_settings s on s.division_id = o.division_id
  where o.id = p_office and o.active and area_office_category(o.office_type) is not null;
  if v_div is null then raise exception 'Office not found'; end if;
  if not v_open then raise exception 'Area collection is closed for this division now.'; end if;

  p_kind := coalesce(nullif(btrim(p_kind), ''), 'area');
  if p_kind not in ('area', 'addressee') then raise exception 'Choose Area or Addressee'; end if;
  v_name := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g');
  if char_length(v_name) < 2 then raise exception 'Enter the name'; end if;
  if char_length(v_name) > 150 then raise exception 'Name is too long (150 letters max)'; end if;
  p_beat := left(btrim(coalesce(p_beat, '')), 10);
  p_token := left(nullif(btrim(coalesce(p_token, '')), ''), 64);
  p_by := left(nullif(btrim(coalesce(p_by, '')), ''), 80);

  -- Simple flood guard: 300 entries a day from one phone.
  if p_token is not null then
    select count(*) into v_today from area_entries where client_token = p_token and created_at > now() - interval '1 day';
    if v_today >= 300 then raise exception 'Too many entries from this phone today. Please try tomorrow.'; end if;
  end if;

  if exists (select 1 from area_entries
             where office_ref = p_office and kind = p_kind and lower(name) = lower(v_name)
               and status <> 'rejected' and replaces is null
               and id is distinct from p_replaces) then
    raise exception '"%" is already listed for this office', v_name;
  end if;

  if p_replaces is not null then
    select * into v_old from area_entries where id = p_replaces and office_ref = p_office;
    if v_old.id is null then raise exception 'Entry not found'; end if;

    if v_old.status = 'pending' then
      if p_token is null or v_old.client_token is distinct from p_token then
        raise exception 'Only the phone that sent this entry can change it while it is awaiting approval';
      end if;
      update area_entries set kind = p_kind, name = v_name, beat_no = p_beat, submitted_by = coalesce(p_by, submitted_by)
      where id = v_old.id;
      return json_build_object('ok', true, 'id', v_old.id, 'changed', true);
    elsif v_old.status = 'approved' then
      -- One open correction per entry per phone.
      delete from area_entries where replaces = v_old.id and status = 'pending' and client_token is not distinct from p_token;
      insert into area_entries (office_ref, division_id, kind, name, beat_no, replaces, submitted_by, client_token)
      values (p_office, v_div, p_kind, v_name, p_beat, v_old.id, p_by, p_token)
      returning id into v_id;
      return json_build_object('ok', true, 'id', v_id, 'correction', true);
    else
      raise exception 'This entry cannot be changed';
    end if;
  end if;

  insert into area_entries (office_ref, division_id, kind, name, beat_no, submitted_by, client_token)
  values (p_office, v_div, p_kind, v_name, p_beat, p_by, p_token)
  returning id into v_id;
  return json_build_object('ok', true, 'id', v_id);
end $$;

-- The sender withdraws an entry that is still awaiting approval.
create or replace function public.area_withdraw(p_id uuid, p_token text)
returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(p_token, '') = '' then return false; end if;
  delete from area_entries where id = p_id and status in ('pending', 'rejected') and client_token = p_token;
  return found;
end $$;

-- Public PIN Code Directory: search approved areas of a division.
create or replace function public.area_directory(p_division uuid, p_q text default '', p_limit int default 100)
returns table (id uuid, kind text, name text, beat_no text, office_name text, category text,
               office_pincode text, sub_division text, sub_office_name text)
language sql stable security definer set search_path = public as $$
  select e.id, e.kind, e.name, e.beat_no, o.office_name, area_office_category(o.office_type),
         o.office_pincode, o.sub_division, o.sub_office_name
  from area_entries e join offices o on o.id = e.office_ref
  where e.division_id = p_division and e.status = 'approved' and e.replaces is null and o.active
    and (coalesce(btrim(p_q), '') = ''
         or e.name ilike '%' || btrim(p_q) || '%'
         or o.office_name ilike '%' || btrim(p_q) || '%'
         or replace(o.office_pincode, ' ', '') like replace(btrim(p_q), ' ', '') || '%')
  order by e.name, o.office_name
  limit least(greatest(coalesce(p_limit, 100), 1), 300)
$$;

-- ---------- Approval (logged-in users with Edit on Area Directory) ----

-- Approve or reject entries. An approved correction replaces the original entry.
create or replace function public.area_review(p_ids uuid[], p_approve boolean, p_note text default '')
returns int
language plpgsql security definer set search_path = public as $$
declare r area_entries; n int := 0;
begin
  for r in select * from area_entries where id = any(p_ids) and status = 'pending' loop
    if not public.can_edit_module(r.division_id, 'area') then
      raise exception 'You do not have approval rights on Area Directory for this division';
    end if;
    if p_approve and r.replaces is not null then
      if exists (select 1 from area_entries where office_ref = r.office_ref and kind = r.kind and lower(name) = lower(r.name)
                 and status <> 'rejected' and replaces is null and id <> r.replaces) then
        raise exception '"%" is already listed for this office', r.name;
      end if;
      update area_entries set kind = r.kind, name = r.name, beat_no = r.beat_no,
             reviewed_by = auth.uid(), reviewed_at = now()
      where id = r.replaces;
      delete from area_entries where id = r.id;
    elsif p_approve then
      update area_entries set status = 'approved', reviewed_by = auth.uid(), reviewed_at = now(), review_note = coalesce(p_note, '')
      where id = r.id;
    else
      update area_entries set status = 'rejected', reviewed_by = auth.uid(), reviewed_at = now(), review_note = left(coalesce(p_note, ''), 200)
      where id = r.id;
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;

-- ---------- Access ---------------------------------------------------
grant select, insert, update, delete on public.area_settings, public.area_entries to authenticated;
grant all on public.area_settings, public.area_entries to service_role;
grant execute on function public.area_office_category(text)                                    to anon, authenticated;
grant execute on function public.area_public(text)                                             to anon, authenticated;
grant execute on function public.area_offices(uuid)                                            to anon, authenticated;
grant execute on function public.area_office_entries(uuid, text)                               to anon, authenticated;
grant execute on function public.area_submit(uuid, text, text, text, text, text, uuid)         to anon, authenticated;
grant execute on function public.area_withdraw(uuid, text)                                     to anon, authenticated;
grant execute on function public.area_directory(uuid, text, int)                               to anon, authenticated;
grant execute on function public.area_review(uuid[], boolean, text)                            to authenticated;

notify pgrst, 'reload schema';
