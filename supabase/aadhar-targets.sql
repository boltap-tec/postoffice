-- =====================================================================
-- Aadhaar: optional Operator ID on each daily entry + targets with achievement.
-- Run once in Supabase -> SQL Editor -> New query -> Run, AFTER schema.sql and
-- module-access.sql. Safe to run again.
--
-- Targets are set by the division admin, Aadhaar module admins and users with
-- Edit on the Aadhaar module. Users with View can see the target report.
-- A target covers one period (from - to) for one office, one sub division or
-- the whole division. Achievement is worked out from the daily entries.
-- =====================================================================
begin;

-- ---------- Operator ID ----------------------------------------------
alter table public.aadhar_entries add column if not exists operator_id text not null default '';

drop function if exists public.get_aadhar_entry(uuid, date);
create or replace function public.get_aadhar_entry(p_station uuid, p_date date)
returns table (new_count int, mbu_count int, mbu_paid_count int, bio_count int, demo_count int,
               entry_place text, camp_details text, camp_address text, operator_id text, submitted_by text, updated_at timestamptz)
language sql stable security definer set search_path = public as $$
  select new_count, mbu_count, mbu_paid_count, bio_count, demo_count, entry_place, camp_details, camp_address, operator_id, submitted_by, updated_at
  from aadhar_entries where station_ref = p_station and entry_date = p_date
$$;

drop function if exists public.submit_aadhar(uuid, date, int, int, int, int, int, text, text, text, text, text);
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

grant execute on function public.get_aadhar_entry(uuid, date) to anon, authenticated;
grant execute on function public.submit_aadhar(uuid, date, int, int, int, int, int, text, text, text, text, text, text) to anon, authenticated;

-- ---------- Targets ---------------------------------------------------
create table if not exists public.aadhar_targets (
  id             uuid primary key default gen_random_uuid(),
  division_id    uuid not null references public.divisions on delete cascade,
  scope          text not null default 'office' check (scope in ('office', 'sub_division', 'division')),
  station_ref    uuid references public.aadhar_stations on delete cascade,   -- scope = office
  sub_division   text not null default '',                                   -- scope = sub_division
  period_from    date not null,
  period_to      date not null,
  target_txn     int  not null default 0 check (target_txn    between 0 and 100000000),
  target_amount  int  not null default 0 check (target_amount between 0 and 1000000000),
  note           text not null default '',
  created_by     uuid default auth.uid() references public.profiles on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint aadhar_targets_period_chk check (period_to >= period_from),
  constraint aadhar_targets_scope_chk check (
    (scope = 'office' and station_ref is not null) or
    (scope = 'sub_division' and station_ref is null and sub_division <> '') or
    (scope = 'division' and station_ref is null))
);
create index if not exists aadhar_targets_div_idx on public.aadhar_targets (division_id, period_from, period_to);

-- One target per office / sub division / division for the same period.
create unique index if not exists aadhar_targets_uniq on public.aadhar_targets
  (division_id, scope, coalesce(station_ref, '00000000-0000-0000-0000-000000000000'::uuid), sub_division, period_from, period_to);

create or replace function public.aadhar_target_touch() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.station_ref is not null then
    select division_id into new.division_id from aadhar_stations where id = new.station_ref;
  end if;
  if tg_op = 'UPDATE' then new.updated_at := now(); end if;
  return new;
end $$;
drop trigger if exists aadhar_target_touch on public.aadhar_targets;
create trigger aadhar_target_touch before insert or update on public.aadhar_targets
  for each row execute function public.aadhar_target_touch();

alter table public.aadhar_targets enable row level security;
drop policy if exists aadhar_targets_read   on public.aadhar_targets;
drop policy if exists aadhar_targets_insert on public.aadhar_targets;
drop policy if exists aadhar_targets_update on public.aadhar_targets;
drop policy if exists aadhar_targets_delete on public.aadhar_targets;
create policy aadhar_targets_read   on public.aadhar_targets for select to authenticated using (public.can_view_module(division_id, 'aadhar'));
create policy aadhar_targets_insert on public.aadhar_targets for insert to authenticated with check (public.can_edit_module(division_id, 'aadhar'));
create policy aadhar_targets_update on public.aadhar_targets for update to authenticated
  using (public.can_edit_module(division_id, 'aadhar')) with check (public.can_edit_module(division_id, 'aadhar'));
create policy aadhar_targets_delete on public.aadhar_targets for delete to authenticated using (public.can_edit_module(division_id, 'aadhar'));

grant select, insert, update, delete on public.aadhar_targets to authenticated;
grant all on public.aadhar_targets to service_role;

commit;
notify pgrst, 'reload schema';
