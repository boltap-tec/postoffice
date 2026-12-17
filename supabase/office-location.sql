-- Adds latitude / longitude to Office Details for the Map menu.
-- Run once in Supabase -> SQL Editor (safe to run again). Already included in schema.sql for new setups.
alter table public.offices add column if not exists latitude double precision;
alter table public.offices add column if not exists longitude double precision;
notify pgrst, 'reload schema';
