-- =====================================================================
-- MODULE ACCESS: per-user View / Edit / Admin rights for each module.
-- Run once in Supabase -> SQL Editor AFTER schema.sql (and it-inventory.sql
-- if you use the IT Asset Desk). Safe to run again.
--
-- Who can do what:
--   superadmin            everything, every division
--   division admin        everything in their division (unchanged), and can
--   (role = 'admin')      add users and give them View / Edit / Admin on any module
--   module admin          a user with level 'admin' on a module: can add users of
--   (level = 'admin')     their division and give them View or Edit on that module
--   user with 'edit'      can view and change that module's data
--   user with 'view'      can only view that module's data
-- =====================================================================

-- New role for staff who get rights module by module.
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check check (role in ('superadmin', 'admin', 'user'));

create table if not exists public.module_access (
  user_id     uuid not null references public.profiles on delete cascade,
  module_key  text not null references public.modules on delete cascade,
  level       text not null check (level in ('view', 'edit', 'admin')),
  granted_by  uuid references public.profiles on delete set null,
  created_at  timestamptz not null default now(),
  primary key (user_id, module_key)
);

-- ---------- Helper functions -----------------------------------------

-- 0 = none, 1 = view, 2 = edit, 3 = admin, for the logged-in user.
create or replace function public.module_level(d uuid, m text) returns int
language sql stable security definer set search_path = public as $$
  select case
    when public.is_superadmin() then 3
    when exists (select 1 from profiles where id = auth.uid() and role = 'admin' and division_id = d) then 3
    else coalesce((
      select case a.level when 'admin' then 3 when 'edit' then 2 when 'view' then 1 else 0 end
      from module_access a join profiles p on p.id = a.user_id
      where a.user_id = auth.uid() and a.module_key = m and p.division_id = d), 0)
  end
$$;

create or replace function public.can_view_module(d uuid, m text) returns boolean
language sql stable security definer set search_path = public as $$ select public.module_level(d, m) >= 1 $$;

create or replace function public.can_edit_module(d uuid, m text) returns boolean
language sql stable security definer set search_path = public as $$ select public.module_level(d, m) >= 2 $$;

-- Can the logged-in user manage (see / add) users of division d?
create or replace function public.can_manage_users(d uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.can_manage_division(d)
      or exists (select 1 from module_access a join profiles p on p.id = a.user_id
                 where a.user_id = auth.uid() and a.level = 'admin' and p.division_id = d)
$$;

-- Can the logged-in user give (or take away) level lvl on module m to user target?
-- Only 'user' accounts get module rights. 'admin' level needs the division admin or superadmin.
create or replace function public.can_grant(target uuid, m text, lvl text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from profiles t
    where t.id = target and t.role = 'user' and t.division_id is not null and t.id <> auth.uid()
      and case when lvl = 'admin' then public.can_manage_division(t.division_id)
               else public.module_level(t.division_id, m) >= 3 end)
$$;

create or replace function public.can_see_user(target uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select target = auth.uid() or public.is_superadmin()
      or exists (select 1 from profiles t where t.id = target and t.division_id is not null
                 and public.can_manage_users(t.division_id))
$$;

-- ---------- Security rules -------------------------------------------

alter table public.module_access enable row level security;

drop policy if exists module_access_read   on public.module_access;
drop policy if exists module_access_insert on public.module_access;
drop policy if exists module_access_update on public.module_access;
drop policy if exists module_access_delete on public.module_access;
create policy module_access_read   on public.module_access for select to authenticated using (public.can_see_user(user_id));
create policy module_access_insert on public.module_access for insert to authenticated with check (public.can_grant(user_id, module_key, level));
create policy module_access_update on public.module_access for update to authenticated
  using (public.can_grant(user_id, module_key, level)) with check (public.can_grant(user_id, module_key, level));
create policy module_access_delete on public.module_access for delete to authenticated using (public.can_grant(user_id, module_key, level));

-- Division admins and module admins can see the users of their division.
drop policy if exists profiles_read on public.profiles;
create policy profiles_read on public.profiles for select to authenticated using (public.can_see_user(id));

-- Aadhaar entry PIN: division admin or Aadhaar module admin.
drop policy if exists pins_all on public.division_pins;
create policy pins_all on public.division_pins for all to authenticated
  using (public.can_manage_division(division_id) or public.module_level(division_id, 'aadhar') >= 3)
  with check (public.can_manage_division(division_id) or public.module_level(division_id, 'aadhar') >= 3);

-- Module tables: View = read, Edit = add / change / delete.
create or replace function pg_temp.module_policies(t text, m text) returns void language plpgsql as $$
begin
  if to_regclass('public.' || t) is null then return; end if;
  execute format('alter table public.%I enable row level security', t);
  execute format('drop policy if exists %I on public.%I', t || '_admin', t);
  execute format('drop policy if exists %I on public.%I', t || '_read', t);
  execute format('drop policy if exists %I on public.%I', t || '_insert', t);
  execute format('drop policy if exists %I on public.%I', t || '_update', t);
  execute format('drop policy if exists %I on public.%I', t || '_delete', t);
  execute format('create policy %I on public.%I for select to authenticated using (public.can_view_module(division_id, %L))', t || '_read', t, m);
  execute format('create policy %I on public.%I for insert to authenticated with check (public.can_edit_module(division_id, %L))', t || '_insert', t, m);
  execute format('create policy %I on public.%I for update to authenticated using (public.can_edit_module(division_id, %L)) with check (public.can_edit_module(division_id, %L))', t || '_update', t, m, m);
  execute format('create policy %I on public.%I for delete to authenticated using (public.can_edit_module(division_id, %L))', t || '_delete', t, m);
end $$;

-- Aadhaar entries (old policy was named aadhar_admin).
drop policy if exists aadhar_admin on public.aadhar_entries;
select pg_temp.module_policies('aadhar_entries', 'aadhar');

select pg_temp.module_policies(t, 'stock')
from unnest(array['stock_vendors','stock_items','stock_account_codes','stock_purchases','stock_issues']) t;

select pg_temp.module_policies(t, 'system_admin')
from unnest(array['it_categories','it_statuses','it_assets','it_services','it_refills','it_transfers',
                  'it_status_changes','it_requirements','it_aadhaar_kits','it_network','it_office_updates',
                  'it_tasks','it_issues']) t;

-- ---------- Table access ---------------------------------------------
grant select, insert, update, delete on public.module_access to authenticated;
grant all on public.module_access to service_role;
grant execute on function public.module_level(uuid, text), public.can_view_module(uuid, text), public.can_edit_module(uuid, text),
  public.can_manage_users(uuid), public.can_grant(uuid, text, text), public.can_see_user(uuid) to authenticated, service_role;
