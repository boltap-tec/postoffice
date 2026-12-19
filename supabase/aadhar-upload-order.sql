-- =====================================================================
-- Aadhaar Daily Upload: office order, shared by everyone in the division.
-- Run once in Supabase -> SQL Editor -> New query -> Run, AFTER schema.sql and
-- module-access.sql. Safe to run again. No existing data is changed.
-- Without it the order is remembered only on the device where it was set.
-- =====================================================================
begin;

create table if not exists public.aadhar_upload_order (
  division_id  uuid primary key references public.divisions on delete cascade,
  office_ids   uuid[] not null default '{}',   -- offices.id, first to last; empty = default order
  updated_at   timestamptz not null default now()
);

alter table public.aadhar_upload_order enable row level security;
drop policy if exists aadhar_upload_order_read   on public.aadhar_upload_order;
drop policy if exists aadhar_upload_order_insert on public.aadhar_upload_order;
drop policy if exists aadhar_upload_order_update on public.aadhar_upload_order;
create policy aadhar_upload_order_read   on public.aadhar_upload_order for select to authenticated using (public.can_view_module(division_id, 'aadhar'));
create policy aadhar_upload_order_insert on public.aadhar_upload_order for insert to authenticated with check (public.can_edit_module(division_id, 'aadhar'));
create policy aadhar_upload_order_update on public.aadhar_upload_order for update to authenticated
  using (public.can_edit_module(division_id, 'aadhar')) with check (public.can_edit_module(division_id, 'aadhar'));

grant select, insert, update on public.aadhar_upload_order to authenticated;
grant all on public.aadhar_upload_order to service_role;

commit;
notify pgrst, 'reload schema';
