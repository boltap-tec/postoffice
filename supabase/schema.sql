-- =====================================================================
-- Post Office Division Portal - Supabase schema
-- Run this whole file once in Supabase -> SQL Editor -> New query -> Run.
-- (If you ran an older version of this file, run supabase/reset.sql first.)
-- =====================================================================


-- =====================================================================
-- CORE: divisions, users, modules, common office master
-- =====================================================================

create table if not exists public.divisions (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique,
  slug        text not null unique check (slug ~ '^[a-z0-9-]+$'),
  created_at  timestamptz not null default now()
);

-- Optional PIN office users must type on the public link (never readable publicly).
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
  ('aadhar',       'Aadhaar',      'Daily Aadhaar transactions (New / MBU / Other)',          true,  1),
  ('stock',        'Stock Branch', 'Purchase, indents to offices, acknowledgement, inventory', true,  2),
  ('system_admin', 'System Admin', 'Systems, stations and hardware',                           false, 3)
on conflict (key) do update set name = excluded.name, description = excluded.description, enabled = excluded.enabled;

-- Common office master used by every module (same columns as the Office_Details sheet).
create table if not exists public.offices (
  id                           uuid primary key default gen_random_uuid(),
  division_id                  uuid not null references public.divisions on delete cascade,
  office_id                    text not null,            -- Office_Apt_ID
  office_name                  text not null,
  office_type                  text not null default '',  -- HPO / SPO / BPO / SDO / PDN
  office_address               text not null default '',
  office_pincode               text not null default '',
  sub_office_name              text not null default '',  -- account S.O (for B.Os)
  sub_division                 text not null default '',
  head_office_name             text not null default '',
  office_incharge_designation  text not null default '',
  office_incharge_name         text not null default '',
  office_incharge_mobile       text not null default '',
  latitude                     double precision,          -- for the Map menu
  longitude                    double precision,
  active                       boolean not null default true,
  created_at                   timestamptz not null default now(),
  unique (division_id, office_id)
);
-- Older databases: add the map location columns if missing.
alter table public.offices add column if not exists latitude double precision;
alter table public.offices add column if not exists longitude double precision;
create index if not exists offices_division_idx on public.offices (division_id, sub_division, office_name);

-- ---------- Helper functions -----------------------------------------

create or replace function public.today_ist() returns date
language sql stable as $$ select (now() at time zone 'Asia/Kolkata')::date $$;

-- Financial year label, e.g. 2026-12-15 -> '2026_2027', 2027-02-01 -> '2026_2027'
create or replace function public.fin_year(d date) returns text
language sql immutable as $$
  select case when extract(month from d) >= 4
              then extract(year from d)::int::text || '_' || (extract(year from d)::int + 1)::text
              else (extract(year from d)::int - 1)::text || '_' || extract(year from d)::int::text end
$$;

create or replace function public.is_superadmin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select role = 'superadmin' from profiles where id = auth.uid()), false)
$$;

create or replace function public.can_manage_division(d uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_superadmin()
      or exists (select 1 from profiles where id = auth.uid() and role = 'admin' and division_id = d)
$$;

-- Every new login user gets a profile. Mobile = part of login email before '@'.
-- Only 9626262427 becomes superadmin; others have no division (no power) until assigned.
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

-- =====================================================================
-- AADHAAR MODULE
-- =====================================================================

-- An office can have 0, 1 or more Aadhaar stations.
create table if not exists public.aadhar_stations (
  id           uuid primary key default gen_random_uuid(),
  division_id  uuid not null references public.divisions on delete cascade,
  office_ref   uuid not null references public.offices on delete cascade,
  station_id   text not null,
  active       boolean not null default true,
  unique (office_ref, station_id)
);

create or replace view public.aadhar_station_list with (security_invoker = on) as
  select s.id, s.division_id, s.office_ref, s.station_id,
         o.sub_division, o.office_id, o.office_name, o.office_type,
         (s.active and o.active) as active
  from public.aadhar_stations s join public.offices o on o.id = s.office_ref;

create table if not exists public.aadhar_entries (
  id              uuid primary key default gen_random_uuid(),
  station_ref     uuid not null references public.aadhar_stations on delete cascade,
  division_id     uuid not null references public.divisions on delete cascade,
  entry_date      date not null,
  -- Same five columns as the yearly report workbook.
  new_count       int  not null default 0 check (new_count      between 0 and 100000),  -- New enrolment (free)
  mbu_count       int  not null default 0 check (mbu_count      between 0 and 100000),  -- Mandatory without amount (free)
  mbu_paid_count  int  not null default 0 check (mbu_paid_count between 0 and 100000),  -- Mandatory with amount (₹125)
  bio_count       int  not null default 0 check (bio_count      between 0 and 100000),  -- Biometric update (₹125)
  demo_count      int  not null default 0 check (demo_count     between 0 and 100000),  -- Demographic update (₹75)
  total           int  generated always as (new_count + mbu_count + mbu_paid_count + bio_count + demo_count) stored,
  -- Amounts, set by trigger: ₹125 = 105 GL + 10 CGST + 10 SGST, ₹75 = 63 + 6 + 6.
  gl_amount       int  not null default 0,   -- Aadhaar GL 1201005500
  cgst_amount     int  not null default 0,   -- CGST 8661003300
  sgst_amount     int  not null default 0,   -- SGST 8661003400
  amount          int  not null default 0,   -- total collected
  -- Where the kit worked that day.
  entry_place     text not null default 'Office' constraint aadhar_entries_place_chk check (entry_place in ('Office', 'Camp')),
  camp_details    text not null default '',
  camp_address    text not null default '',
  operator_id     text not null default '',   -- Aadhaar operator ID (optional)
  submitted_by    text,
  submitted_at    timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (station_ref, entry_date)
);
create index if not exists aadhar_div_date_idx on public.aadhar_entries (division_id, entry_date);

-- Division always comes from the parent row (cannot be spoofed).
create or replace function public.aadhar_station_set_division() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  select division_id into new.division_id from offices where id = new.office_ref;
  return new;
end $$;
drop trigger if exists aadhar_station_set_division on public.aadhar_stations;
create trigger aadhar_station_set_division before insert or update on public.aadhar_stations
  for each row execute function public.aadhar_station_set_division();

create or replace function public.aadhar_set_division() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  select division_id into new.division_id from aadhar_stations where id = new.station_ref;
  new.gl_amount   := 105 * (new.mbu_paid_count + new.bio_count) + 63 * new.demo_count;
  new.cgst_amount :=  10 * (new.mbu_paid_count + new.bio_count) +  6 * new.demo_count;
  new.sgst_amount :=  10 * (new.mbu_paid_count + new.bio_count) +  6 * new.demo_count;
  new.amount      := new.gl_amount + new.cgst_amount + new.sgst_amount;
  if tg_op = 'UPDATE' then new.updated_at := now(); end if;
  return new;
end $$;
drop trigger if exists aadhar_set_division on public.aadhar_entries;
create trigger aadhar_set_division before insert or update on public.aadhar_entries
  for each row execute function public.aadhar_set_division();

-- =====================================================================
-- STOCK BRANCH MODULE
-- =====================================================================

create table if not exists public.stock_vendors (
  id           uuid primary key default gen_random_uuid(),
  division_id  uuid not null references public.divisions on delete cascade,
  vendor_code  text not null,                 -- Vendor_ID e.g. Gowtham Stores_V1
  name         text not null,
  address      text not null default '',
  pincode      text not null default '',
  mobile       text not null default '',
  vendor_type  text not null default 'Local_Vendor',  -- Local_Vendor / Gem / Other
  created_at   timestamptz not null default now(),
  unique (division_id, vendor_code)
);

create table if not exists public.stock_items (
  id                      uuid primary key default gen_random_uuid(),
  division_id             uuid not null references public.divisions on delete cascade,
  item_code               text not null,      -- Item_ID e.g. A4_I1
  name                    text not null,
  description             text not null default '',
  unit_type               text not null default '',
  remarks                 text not null default '',
  category                text not null default 'Other',
  warranty_period         text not null default '',
  license_renewal_period  text not null default '',
  instructions            text not null default '',  -- printed on invoice, one line per row (Line1..Line7)
  created_at              timestamptz not null default now(),
  unique (division_id, item_code)
);

create table if not exists public.stock_account_codes (
  id           uuid primary key default gen_random_uuid(),
  division_id  uuid not null references public.divisions on delete cascade,
  code         text not null,
  name         text not null default '',
  description  text not null default '',
  unique (division_id, code)
);

create table if not exists public.stock_purchases (
  id              uuid primary key default gen_random_uuid(),
  division_id     uuid not null references public.divisions on delete cascade,
  purchase_code   text,                       -- Purchase_ID from the old sheet (P1, P2...)
  purchase_date   date not null,
  year_id         text generated always as (public.fin_year(purchase_date)) stored,
  item_ref        uuid not null references public.stock_items on delete restrict,
  vendor_ref      uuid references public.stock_vendors on delete set null,
  account_ref     uuid references public.stock_account_codes on delete set null,
  purchase_type   text not null default '',   -- Gem / Local_Vendor / Other
  qty             numeric(12,2) not null check (qty >= 0),
  rate            numeric(12,2) not null default 0,
  total_amount    numeric(14,2) not null default 0,
  purchase_no     text not null default '',   -- GEM contract / bill no
  remarks         text not null default '',
  created_at      timestamptz not null default now(),
  unique (division_id, purchase_code)
);
create index if not exists stock_purchases_idx on public.stock_purchases (division_id, purchase_date);

-- Sale indent = items issued to an office. One row per item line.
create table if not exists public.stock_issues (
  id              uuid primary key default gen_random_uuid(),
  division_id     uuid not null references public.divisions on delete cascade,
  issue_code      text,                       -- ID from the old sheet (S1, S2...)
  indent_date     date not null,
  year_id         text generated always as (public.fin_year(indent_date)) stored,
  indent_no       int not null default 1,
  office_ref      uuid not null references public.offices on delete restrict,
  item_ref        uuid not null references public.stock_items on delete restrict,
  qty             numeric(12,2) not null check (qty > 0),
  remarks         text not null default '',
  purchase_no     text not null default '',
  ack_received    boolean not null default false,
  ack_date        date,
  created_at      timestamptz not null default now(),
  unique (division_id, issue_code)
);
create index if not exists stock_issues_idx on public.stock_issues (division_id, indent_date);
create index if not exists stock_issues_office_idx on public.stock_issues (office_ref, year_id, indent_no);

-- Main stock: purchased - issued, per item.
create or replace view public.stock_balance with (security_invoker = on) as
  select i.id as item_ref, i.division_id, i.item_code, i.name, i.description, i.remarks, i.unit_type,
         coalesce(p.qty, 0) as purchased_qty,
         coalesce(s.qty, 0) as issued_qty,
         coalesce(p.qty, 0) - coalesce(s.qty, 0) as available_qty,
         coalesce(p.amount, 0) as purchased_amount
  from public.stock_items i
  left join (select item_ref, sum(qty) qty, sum(total_amount) amount from public.stock_purchases group by item_ref) p on p.item_ref = i.id
  left join (select item_ref, sum(qty) qty from public.stock_issues group by item_ref) s on s.item_ref = i.id;

-- =====================================================================
-- ROW LEVEL SECURITY
-- =====================================================================

alter table public.divisions            enable row level security;
alter table public.division_pins        enable row level security;
alter table public.profiles             enable row level security;
alter table public.modules              enable row level security;
alter table public.offices              enable row level security;
alter table public.aadhar_stations      enable row level security;
alter table public.aadhar_entries       enable row level security;
alter table public.stock_vendors        enable row level security;
alter table public.stock_items          enable row level security;
alter table public.stock_account_codes  enable row level security;
alter table public.stock_purchases      enable row level security;
alter table public.stock_issues         enable row level security;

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

-- Offices and stations are readable by the public division link (names only, no figures).
-- spm.sql later limits this to each login's own division / office: after running this file again, run spm.sql again.
drop policy if exists offices_read  on public.offices;
drop policy if exists offices_write on public.offices;
create policy offices_read  on public.offices for select using (true);
create policy offices_write on public.offices for all to authenticated
  using (public.can_manage_division(division_id)) with check (public.can_manage_division(division_id));

drop policy if exists stations_read  on public.aadhar_stations;
drop policy if exists stations_write on public.aadhar_stations;
create policy stations_read  on public.aadhar_stations for select using (true);
create policy stations_write on public.aadhar_stations for all to authenticated
  using (public.can_manage_division(division_id)) with check (public.can_manage_division(division_id));

drop policy if exists aadhar_admin on public.aadhar_entries;
create policy aadhar_admin on public.aadhar_entries for all to authenticated
  using (public.can_manage_division(division_id)) with check (public.can_manage_division(division_id));

-- Stock: only the division's admin (and superadmin).
do $$
declare t text;
begin
  foreach t in array array['stock_vendors','stock_items','stock_account_codes','stock_purchases','stock_issues'] loop
    execute format('drop policy if exists %1$s_admin on public.%1$s', t);
    execute format('create policy %1$s_admin on public.%1$s for all to authenticated
                    using (public.can_manage_division(division_id)) with check (public.can_manage_division(division_id))', t);
  end loop;
end $$;

-- =====================================================================
-- PUBLIC FUNCTIONS (used by the division link, no login)
-- =====================================================================

create or replace function public.division_public(p_slug text)
returns table (id uuid, name text, slug text, pin_required boolean)
language sql stable security definer set search_path = public as $$
  select d.id, d.name, d.slug, nullif(p.entry_pin, '') is not null
  from divisions d left join division_pins p on p.division_id = d.id
  where d.slug = lower(p_slug)
$$;

create or replace function public.get_aadhar_entry(p_station uuid, p_date date)
returns table (new_count int, mbu_count int, mbu_paid_count int, bio_count int, demo_count int,
               entry_place text, camp_details text, camp_address text, operator_id text, submitted_by text, updated_at timestamptz)
language sql stable security definer set search_path = public as $$
  select new_count, mbu_count, mbu_paid_count, bio_count, demo_count, entry_place, camp_details, camp_address, operator_id, submitted_by, updated_at
  from aadhar_entries where station_ref = p_station and entry_date = p_date
$$;

create or replace function public.submit_aadhar(
  p_station uuid, p_date date, p_new int, p_mbu int, p_mbu_paid int, p_bio int, p_demo int,
  p_place text default 'Office', p_camp_details text default '', p_camp_address text default '',
  p_name text default null, p_pin text default null, p_operator text default '')
returns json
language plpgsql security definer set search_path = public as $$
declare
  v_div uuid; v_pin text; v_row aadhar_entries;
begin
  select s.division_id, p.entry_pin into v_div, v_pin
  from aadhar_stations s
  join offices o on o.id = s.office_ref
  left join division_pins p on p.division_id = s.division_id
  where s.id = p_station and s.active and o.active;

  if v_div is null then raise exception 'Office / station not found'; end if;
  if coalesce(v_pin, '') <> '' and coalesce(p_pin, '') <> v_pin then
    raise exception 'Wrong PIN. Ask your division admin for the PIN.';
  end if;
  if p_date is null or p_date > today_ist() or p_date < today_ist() - 7 then
    raise exception 'Date must be today or within the last 7 days';
  end if;
  if coalesce(p_new, -1) < 0 or coalesce(p_mbu, -1) < 0 or coalesce(p_mbu_paid, -1) < 0
     or coalesce(p_bio, -1) < 0 or coalesce(p_demo, -1) < 0 then
    raise exception 'Counts must be 0 or more';
  end if;
  p_place := coalesce(nullif(trim(p_place), ''), 'Office');
  if p_place not in ('Office', 'Camp') then raise exception 'Place must be Office or Camp'; end if;
  if p_place = 'Camp' and (coalesce(trim(p_camp_details), '') = '' or coalesce(trim(p_camp_address), '') = '') then
    raise exception 'Enter the camp details and camp address';
  end if;
  if p_place = 'Office' then p_camp_details := ''; p_camp_address := ''; end if;

  insert into aadhar_entries (station_ref, division_id, entry_date, new_count, mbu_count, mbu_paid_count, bio_count, demo_count,
                              entry_place, camp_details, camp_address, operator_id, submitted_by)
  values (p_station, v_div, p_date, p_new, p_mbu, p_mbu_paid, p_bio, p_demo,
          p_place, left(trim(coalesce(p_camp_details, '')), 200), left(trim(coalesce(p_camp_address, '')), 300),
          left(trim(coalesce(p_operator, '')), 40), left(nullif(trim(p_name), ''), 80))
  on conflict (station_ref, entry_date) do update
    set new_count = excluded.new_count, mbu_count = excluded.mbu_count, mbu_paid_count = excluded.mbu_paid_count,
        bio_count = excluded.bio_count, demo_count = excluded.demo_count, entry_place = excluded.entry_place,
        camp_details = excluded.camp_details, camp_address = excluded.camp_address,
        operator_id = excluded.operator_id, submitted_by = excluded.submitted_by
  returning * into v_row;

  return json_build_object('ok', true, 'id', v_row.id, 'total', v_row.total, 'amount', v_row.amount);
end $$;

-- Updated / not-updated list for one division and date (no counts; safe publicly).
create or replace function public.aadhar_status(p_division uuid, p_date date)
returns table (station_ref uuid, sub_division text, office_id text, office_name text,
               station_id text, updated boolean, updated_at timestamptz)
language sql stable security definer set search_path = public as $$
  select s.id, o.sub_division, o.office_id, o.office_name, s.station_id,
         e.id is not null, e.updated_at
  from aadhar_stations s
  join offices o on o.id = s.office_ref
  left join aadhar_entries e on e.station_ref = s.id and e.entry_date = p_date
  where s.division_id = p_division and s.active and o.active
  order by o.sub_division, o.office_name, s.station_id
$$;

-- Latest entry per station, for the office list on the public link.
create or replace function public.aadhar_last_updates(p_division uuid)
returns table (station_ref uuid, last_date date, updated_at timestamptz)
language sql stable security definer set search_path = public as $$
  select distinct on (e.station_ref) e.station_ref, e.entry_date, e.updated_at
  from aadhar_entries e
  join aadhar_stations s on s.id = e.station_ref
  join offices o on o.id = s.office_ref
  where s.division_id = p_division and s.active and o.active
  order by e.station_ref, e.entry_date desc
$$;

-- Superadmin overview: one row per division for a date.
create or replace function public.aadhar_summary(p_date date)
returns table (division_id uuid, division_name text, slug text, total_offices bigint, updated bigint,
               new_total bigint, mbu_total bigint, mbu_paid_total bigint, bio_total bigint, demo_total bigint,
               txn_total bigint, gl_total bigint, cgst_total bigint, sgst_total bigint, amount_total bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_superadmin() then raise exception 'Not allowed'; end if;
  return query
  select d.id, d.name, d.slug,
         count(s.id), count(e.id),
         coalesce(sum(e.new_count), 0), coalesce(sum(e.mbu_count), 0), coalesce(sum(e.mbu_paid_count), 0),
         coalesce(sum(e.bio_count), 0), coalesce(sum(e.demo_count), 0), coalesce(sum(e.total), 0),
         coalesce(sum(e.gl_amount), 0), coalesce(sum(e.cgst_amount), 0), coalesce(sum(e.sgst_amount), 0), coalesce(sum(e.amount), 0)
  from divisions d
  left join aadhar_stations s on s.division_id = d.id and s.active
  left join aadhar_entries e on e.station_ref = s.id and e.entry_date = p_date
  group by d.id, d.name, d.slug
  order by d.name;
end $$;

grant select on public.aadhar_station_list to anon, authenticated;
grant select on public.stock_balance to authenticated;
grant execute on function public.division_public(text)                                 to anon, authenticated;
grant execute on function public.get_aadhar_entry(uuid, date)                          to anon, authenticated;
grant execute on function public.submit_aadhar(uuid, date, int, int, int, int, int, text, text, text, text, text, text) to anon, authenticated;
grant execute on function public.aadhar_status(uuid, date)                              to anon, authenticated;
grant execute on function public.aadhar_last_updates(uuid) to anon, authenticated;
grant execute on function public.aadhar_summary(date)                                   to authenticated;

-- =====================================================================
-- TABLE ACCESS (same as supabase/grants.sql)
-- =====================================================================
grant usage on schema public to anon, authenticated, service_role;

-- Public division link (no login): read division names, offices and Aadhaar stations only.
grant select on public.divisions, public.modules, public.offices, public.aadhar_stations, public.aadhar_station_list to anon;

-- Logged-in admins: full access, limited by Row Level Security to their own division.
grant select, insert, update, delete on all tables in schema public to authenticated;

-- Server (admin user management API).
grant all on all tables in schema public to service_role;
grant execute on all functions in schema public to service_role;
