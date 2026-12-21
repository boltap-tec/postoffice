-- =====================================================================
-- Aadhaar UIDAI Check: day-wise count of every kit as shown by UIDAI,
-- to compare with the entries saved by the offices.
-- Run once in Supabase -> SQL Editor -> New query -> Run, AFTER schema.sql and
-- module-access.sql. Safe to run again. No existing data is changed.
--
-- Uploading needs Edit on the Aadhaar module; View can see the comparison.
-- Uploading the same dates again replaces their counts.
-- =====================================================================
begin;

create table if not exists public.aadhar_uidai_counts (
  division_id  uuid not null references public.divisions on delete cascade,
  station_id   text not null check (station_id <> ''),     -- same ID as aadhar_stations.station_id
  count_date   date not null,
  total        int  not null check (total between 0 and 100000),
  office_name  text not null default '',                   -- name in the UIDAI file
  file_name    text not null default '',
  uploaded_by  uuid default auth.uid() references public.profiles on delete set null,
  uploaded_at  timestamptz not null default now(),
  primary key (division_id, station_id, count_date)
);
create index if not exists aadhar_uidai_date_idx on public.aadhar_uidai_counts (division_id, count_date);

-- Who uploaded and when always come from the server, also when counts are replaced.
create or replace function public.aadhar_uidai_touch() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.uploaded_by := auth.uid();
  new.uploaded_at := now();
  return new;
end $$;
drop trigger if exists aadhar_uidai_touch on public.aadhar_uidai_counts;
create trigger aadhar_uidai_touch before insert or update on public.aadhar_uidai_counts
  for each row execute function public.aadhar_uidai_touch();

alter table public.aadhar_uidai_counts enable row level security;
drop policy if exists aadhar_uidai_read   on public.aadhar_uidai_counts;
drop policy if exists aadhar_uidai_insert on public.aadhar_uidai_counts;
drop policy if exists aadhar_uidai_update on public.aadhar_uidai_counts;
create policy aadhar_uidai_read   on public.aadhar_uidai_counts for select to authenticated using (public.can_view_module(division_id, 'aadhar'));
create policy aadhar_uidai_insert on public.aadhar_uidai_counts for insert to authenticated with check (public.can_edit_module(division_id, 'aadhar'));
create policy aadhar_uidai_update on public.aadhar_uidai_counts for update to authenticated
  using (public.can_edit_module(division_id, 'aadhar')) with check (public.can_edit_module(division_id, 'aadhar'));

grant select, insert, update on public.aadhar_uidai_counts to authenticated;
grant all on public.aadhar_uidai_counts to service_role;

commit;
notify pgrst, 'reload schema';
