-- Table access for Supabase's API roles. Newer Supabase projects do not grant
-- these automatically. Row Level Security policies still decide which rows
-- each user can see or change. Safe to run more than once.

grant usage on schema public to anon, authenticated, service_role;

-- Public division link (no login): read division names, offices and Aadhaar stations only.
grant select on public.divisions, public.modules, public.offices, public.aadhar_stations, public.aadhar_station_list to anon;

-- Logged-in admins: full access, limited by Row Level Security to their own division.
grant select, insert, update, delete on all tables in schema public to authenticated;

-- Server (admin user management API).
grant all on all tables in schema public to service_role;
grant execute on all functions in schema public to service_role;
