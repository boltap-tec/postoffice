-- =====================================================================
-- Aadhaar: five transaction columns + amount split (Aadhaar GL / CGST / SGST / Total)
-- + where the kit worked (Office / Camp) and the camp details and address
-- Same columns and fees as the division's yearly report workbook:
--   New enrolment                 free
--   Mandatory (without amount)    free
--   Mandatory (with amount)       ₹125 = 105 GL (1201005500) + 10 CGST (8661003300) + 10 SGST (8661003400)
--   Biometric update              ₹125 = 105 GL + 10 CGST + 10 SGST
--   Demographic update            ₹75  =  63 GL +  6 CGST +  6 SGST
-- Run once in Supabase -> SQL Editor -> New query -> Run. Safe to run again.
-- (Already included in schema.sql for new installs.)
-- =====================================================================
begin;

alter table public.aadhar_entries
  add column if not exists mbu_paid_count int not null default 0 check (mbu_paid_count between 0 and 100000),
  add column if not exists bio_count      int not null default 0 check (bio_count      between 0 and 100000),
  add column if not exists demo_count     int not null default 0 check (demo_count     between 0 and 100000),
  add column if not exists gl_amount      int not null default 0,
  add column if not exists cgst_amount    int not null default 0,
  add column if not exists sgst_amount    int not null default 0,
  add column if not exists amount         int not null default 0,
  -- Where the kit worked that day: in its own office (default) or taken out to a camp.
  add column if not exists entry_place    text not null default 'Office',
  add column if not exists camp_details   text not null default '',
  add column if not exists camp_address   text not null default '';

alter table public.aadhar_entries drop constraint if exists aadhar_entries_place_chk;
alter table public.aadhar_entries add constraint aadhar_entries_place_chk check (entry_place in ('Office', 'Camp'));

do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'aadhar_entries' and column_name = 'other_count') then
    -- The old "Other" was biometric + demographic together. Keep it as Biometric until it is corrected.
    update public.aadhar_entries set bio_count = other_count where other_count > 0 and bio_count = 0 and demo_count = 0;
    alter table public.aadhar_entries drop column total;
    alter table public.aadhar_entries drop column other_count;
    alter table public.aadhar_entries
      add column total int generated always as (new_count + mbu_count + mbu_paid_count + bio_count + demo_count) stored;
  end if;
end $$;

-- Division and amounts are always set by the database (cannot be spoofed by the client).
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

-- Fill amounts for rows saved before this change (without touching their "updated at" time).
alter table public.aadhar_entries disable trigger aadhar_set_division;
update public.aadhar_entries set
  gl_amount   = 105 * (mbu_paid_count + bio_count) + 63 * demo_count,
  cgst_amount =  10 * (mbu_paid_count + bio_count) +  6 * demo_count,
  sgst_amount =  10 * (mbu_paid_count + bio_count) +  6 * demo_count,
  amount      = 125 * (mbu_paid_count + bio_count) + 75 * demo_count;
alter table public.aadhar_entries enable trigger aadhar_set_division;

drop function if exists public.get_aadhar_entry(uuid, date);
drop function if exists public.submit_aadhar(uuid, date, int, int, int, text, text);
drop function if exists public.submit_aadhar(uuid, date, int, int, int, int, int, text, text);
drop function if exists public.submit_aadhar(uuid, date, int, int, int, int, int, text, text, text, text, text);
drop function if exists public.aadhar_summary(date);

create or replace function public.get_aadhar_entry(p_station uuid, p_date date)
returns table (new_count int, mbu_count int, mbu_paid_count int, bio_count int, demo_count int,
               entry_place text, camp_details text, camp_address text, submitted_by text, updated_at timestamptz)
language sql stable security definer set search_path = public as $$
  select new_count, mbu_count, mbu_paid_count, bio_count, demo_count, entry_place, camp_details, camp_address, submitted_by, updated_at
  from aadhar_entries where station_ref = p_station and entry_date = p_date
$$;

create or replace function public.submit_aadhar(
  p_station uuid, p_date date, p_new int, p_mbu int, p_mbu_paid int, p_bio int, p_demo int,
  p_place text default 'Office', p_camp_details text default '', p_camp_address text default '',
  p_name text default null, p_pin text default null)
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
                              entry_place, camp_details, camp_address, submitted_by)
  values (p_station, v_div, p_date, p_new, p_mbu, p_mbu_paid, p_bio, p_demo,
          p_place, left(trim(coalesce(p_camp_details, '')), 200), left(trim(coalesce(p_camp_address, '')), 300),
          left(nullif(trim(p_name), ''), 80))
  on conflict (station_ref, entry_date) do update
    set new_count = excluded.new_count, mbu_count = excluded.mbu_count, mbu_paid_count = excluded.mbu_paid_count,
        bio_count = excluded.bio_count, demo_count = excluded.demo_count, entry_place = excluded.entry_place,
        camp_details = excluded.camp_details, camp_address = excluded.camp_address, submitted_by = excluded.submitted_by
  returning * into v_row;

  return json_build_object('ok', true, 'id', v_row.id, 'total', v_row.total, 'amount', v_row.amount);
end $$;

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

grant execute on function public.get_aadhar_entry(uuid, date)                                     to anon, authenticated;
grant execute on function public.submit_aadhar(uuid, date, int, int, int, int, int, text, text, text, text, text) to anon, authenticated;
grant execute on function public.aadhar_summary(date)                                              to authenticated;

commit;
notify pgrst, 'reload schema';
