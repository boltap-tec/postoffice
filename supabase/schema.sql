-- =====================================================================
-- Post Office Division Portal - Supabase schema
-- Run this whole file once in Supabase -> SQL Editor -> New query -> Run.
-- It is safe to re-run (uses IF NOT EXISTS / OR REPLACE where possible).
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------- Tables ----------------------------------------------------

create table if not exists public.divisions (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique,
  slug        text not null unique check (slug ~ '^[a-z0-9-]+$'),
  created_at  timestamptz not null default now()
);

-- Optional PIN that office users must type when submitting (kept in a
-- separate table so the public link can never read it).
create table if not exists public.division_pins (
  division_id uuid primary key references public.divisions on delete cascade,
  entry_pin   text
);

create table if not exists public.profiles (
  id           uuid primary key references auth.users on delete cascade,
  mobile       text not null unique,
  full_name    text,
  role         text not null default 'admin' check (role in ('superadmin', 'admin')),
  division_id  uuid references public.divisions on delete set null,
  created_at   timestamptz not null default now()
);

create table if not exists public.modules (
  key          text primary key,
  name         text not null,
  description  text,
  enabled      boolean not null default false,
  sort         int not null default 0
);

insert into public.modules (key, name, description, enabled, sort) values
  ('aadhar',       'Aadhaar',      'Daily Aadhaar transactions (New / MBU / Other)', true,  1),
  ('stock',        'Stock',        'Stock and inventory tracking',                   false, 2),
  ('system_admin', 'System Admin', 'Systems, stations and hardware',                 false, 3)
on conflict (key) do nothing;

create table if not exists public.offices (
  id            uuid primary key default gen_random_uuid(),
  division_id   uuid not null references public.divisions on delete cascade,
  sub_division  text not null default '',
  office_id     text not null,
  office_name   text not null,
  station_id    text not null default '',
  active        boolean not null default true,
  created_at    timestamptz not null default now(),
  unique (division_id, office_id, station_id)
);
create index if not exists offices_division_idx on public.offices (division_id, sub_division, office_name);

create table if not exists public.aadhar_entries (
  id            uuid primary key default gen_random_uuid(),
  office_ref    uuid not null references public.offices on delete cascade,
  division_id   uuid not null references public.divisions on delete cascade,
  entry_date    date not null,
  new_count     int  not null default 0 check (new_count   between 0 and 100000),
  mbu_count     int  not null default 0 check (mbu_count   between 0 and 100000),
  other_count   int  not null default 0 check (other_count between 0 and 100000),
  total         int  generated always as (new_count + mbu_count + other_count) stored,
  submitted_by  text,
  submitted_at  timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (office_ref, entry_date)
);
create index if not exists aadhar_div_date_idx on public.aadhar_entries (division_id, entry_date);

-- ---------- Helper functions -----------------------------------------

create or replace function public.today_ist() returns date
language sql stable as $$ select (now() at time zone 'Asia/Kolkata')::date $$;

create or replace function public.is_superadmin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select role = 'superadmin' from profiles where id = auth.uid()), false)
$$;

create or replace function public.can_manage_division(d uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_superadmin()
      or exists (select 1 from profiles where id = auth.uid() and role = 'admin' and division_id = d)
$$;

-- Every new login user gets a profile. The mobile number is the part of the
-- login email before '@'. Only 9626262427 becomes superadmin. Everyone else
-- starts as an admin with NO division (no power) until the superadmin assigns one.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_mobile text := split_part(new.email, '@', 1);
begin
  insert into public.profiles (id, mobile, full_name, role)
  values (new.id, v_mobile, new.raw_user_meta_data ->> 'full_name',
          case when v_mobile = '9626262427' then 'superadmin' else 'admin' end)
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Entries always take their division from the office (cannot be spoofed).
create or replace function public.aadhar_set_division() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  select division_id into new.division_id from offices where id = new.office_ref;
  if tg_op = 'UPDATE' then new.updated_at := now(); end if;
  return new;
end $$;

drop trigger if exists aadhar_set_division on public.aadhar_entries;
create trigger aadhar_set_division before insert or update on public.aadhar_entries
  for each row execute function public.aadhar_set_division();

-- ---------- Row Level Security ---------------------------------------

alter table public.divisions      enable row level security;
alter table public.division_pins  enable row level security;
alter table public.profiles       enable row level security;
alter table public.modules        enable row level security;
alter table public.offices        enable row level security;
alter table public.aadhar_entries enable row level security;

drop policy if exists divisions_read  on public.divisions;
drop policy if exists divisions_write on public.divisions;
create policy divisions_read  on public.divisions for select using (true);
create policy divisions_write on public.divisions for all to authenticated
  using (public.is_superadmin()) with check (public.is_superadmin());

drop policy if exists pins_all on public.division_pins;
create policy pins_all on public.division_pins for all to authenticated
  using (public.can_manage_division(division_id)) with check (public.can_manage_division(division_id));

drop policy if exists profiles_read  on public.profiles;
drop policy if exists profiles_write on public.profiles;
create policy profiles_read  on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_superadmin());
create policy profiles_write on public.profiles for update to authenticated
  using (public.is_superadmin()) with check (public.is_superadmin());

drop policy if exists modules_read  on public.modules;
drop policy if exists modules_write on public.modules;
create policy modules_read  on public.modules for select using (true);
create policy modules_write on public.modules for update to authenticated
  using (public.is_superadmin()) with check (public.is_superadmin());

drop policy if exists offices_read  on public.offices;
drop policy if exists offices_write on public.offices;
create policy offices_read  on public.offices for select using (true);
create policy offices_write on public.offices for all to authenticated
  using (public.can_manage_division(division_id)) with check (public.can_manage_division(division_id));

drop policy if exists aadhar_admin on public.aadhar_entries;
create policy aadhar_admin on public.aadhar_entries for all to authenticated
  using (public.can_manage_division(division_id)) with check (public.can_manage_division(division_id));

-- ---------- Public functions (used by the division link, no login) ---

create or replace function public.division_public(p_slug text)
returns table (id uuid, name text, slug text, pin_required boolean)
language sql stable security definer set search_path = public as $$
  select d.id, d.name, d.slug, coalesce(nullif(p.entry_pin, ''), null) is not null
  from divisions d left join division_pins p on p.division_id = d.id
  where d.slug = lower(p_slug)
$$;

create or replace function public.get_aadhar_entry(p_office uuid, p_date date)
returns table (new_count int, mbu_count int, other_count int, submitted_by text, updated_at timestamptz)
language sql stable security definer set search_path = public as $$
  select new_count, mbu_count, other_count, submitted_by, updated_at
  from aadhar_entries where office_ref = p_office and entry_date = p_date
$$;

create or replace function public.submit_aadhar(
  p_office uuid, p_date date, p_new int, p_mbu int, p_other int,
  p_name text default null, p_pin text default null)
returns json
language plpgsql security definer set search_path = public as $$
declare
  v_div uuid; v_pin text; v_row aadhar_entries;
begin
  select o.division_id, p.entry_pin into v_div, v_pin
  from offices o left join division_pins p on p.division_id = o.division_id
  where o.id = p_office and o.active;

  if v_div is null then raise exception 'Office not found'; end if;
  if coalesce(v_pin, '') <> '' and coalesce(p_pin, '') <> v_pin then
    raise exception 'Wrong PIN. Ask your division admin for the PIN.';
  end if;
  if p_date is null or p_date > today_ist() or p_date < today_ist() - 7 then
    raise exception 'Date must be today or within the last 7 days';
  end if;
  if coalesce(p_new, -1) < 0 or coalesce(p_mbu, -1) < 0 or coalesce(p_other, -1) < 0 then
    raise exception 'Counts must be 0 or more';
  end if;

  insert into aadhar_entries (office_ref, division_id, entry_date, new_count, mbu_count, other_count, submitted_by)
  values (p_office, v_div, p_date, p_new, p_mbu, p_other, left(nullif(trim(p_name), ''), 80))
  on conflict (office_ref, entry_date) do update
    set new_count = excluded.new_count, mbu_count = excluded.mbu_count,
        other_count = excluded.other_count, submitted_by = excluded.submitted_by
  returning * into v_row;

  return json_build_object('ok', true, 'id', v_row.id, 'total', v_row.total);
end $$;

-- Updated / not-updated list for one division and date (no counts, safe to show publicly).
create or replace function public.aadhar_status(p_division uuid, p_date date)
returns table (office_ref uuid, sub_division text, office_id text, office_name text,
               station_id text, updated boolean, updated_at timestamptz)
language sql stable security definer set search_path = public as $$
  select o.id, o.sub_division, o.office_id, o.office_name, o.station_id,
         e.id is not null, e.updated_at
  from offices o
  left join aadhar_entries e on e.office_ref = o.id and e.entry_date = p_date
  where o.division_id = p_division and o.active
  order by o.sub_division, o.office_name, o.station_id
$$;

-- Superadmin overview: one row per division for a date.
create or replace function public.aadhar_summary(p_date date)
returns table (division_id uuid, division_name text, slug text, total_offices bigint,
               updated bigint, new_total bigint, mbu_total bigint, other_total bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_superadmin() then raise exception 'Not allowed'; end if;
  return query
  select d.id, d.name, d.slug,
         count(o.id), count(e.id),
         coalesce(sum(e.new_count), 0), coalesce(sum(e.mbu_count), 0), coalesce(sum(e.other_count), 0)
  from divisions d
  left join offices o on o.division_id = d.id and o.active
  left join aadhar_entries e on e.office_ref = o.id and e.entry_date = p_date
  group by d.id, d.name, d.slug
  order by d.name;
end $$;

grant execute on function public.division_public(text)                                 to anon, authenticated;
grant execute on function public.get_aadhar_entry(uuid, date)                          to anon, authenticated;
grant execute on function public.submit_aadhar(uuid, date, int, int, int, text, text) to anon, authenticated;
grant execute on function public.aadhar_status(uuid, date)                              to anon, authenticated;
grant execute on function public.aadhar_summary(date)                                   to authenticated;
