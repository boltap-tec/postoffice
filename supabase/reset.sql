-- DANGER: deletes ALL portal data (divisions, offices, Aadhaar and stock records).
-- Login users and their profiles are kept.
-- Only needed if you ran an OLDER version of schema.sql. Run this, then run schema.sql.

drop view  if exists public.stock_balance;
drop view  if exists public.aadhar_station_list;
drop table if exists public.stock_issues cascade;
drop table if exists public.stock_purchases cascade;
drop table if exists public.stock_account_codes cascade;
drop table if exists public.stock_items cascade;
drop table if exists public.stock_vendors cascade;
drop table if exists public.booking_rows cascade;
drop table if exists public.booking_uploads cascade;
drop table if exists public.aadhar_upload_order cascade;
drop table if exists public.aadhar_entries cascade;
drop table if exists public.aadhar_stations cascade;
drop table if exists public.offices cascade;
drop function if exists public.get_aadhar_entry(uuid, date);
drop function if exists public.submit_aadhar(uuid, date, int, int, int, text, text);
drop function if exists public.submit_aadhar(uuid, date, int, int, int, int, int, text, text, text, text, text);
drop function if exists public.aadhar_status(uuid, date);
drop function if exists public.aadhar_last_updates(uuid);
drop function if exists public.aadhar_summary(date);
