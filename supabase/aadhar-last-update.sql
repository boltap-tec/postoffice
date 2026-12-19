-- =====================================================================
-- Aadhaar: last updated date of every office on the public link.
-- Run once in Supabase -> SQL Editor -> New query -> Run, AFTER schema.sql.
-- Safe to run again. Only adds a read function; no data is changed.
-- =====================================================================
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

grant execute on function public.aadhar_last_updates(uuid) to anon, authenticated;

notify pgrst, 'reload schema';
