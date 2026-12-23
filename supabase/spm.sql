-- =====================================================================
-- SPM MODULE: Half Margin and Interest Posting for every sub office,
-- online and from the offline desktop tool (SPM Tool).
-- Run once in Supabase -> SQL Editor AFTER schema.sql and module-access.sql.
-- Safe to run again.
--
-- Who sees what (enforced here, not only on the screens):
--   superadmin, division admin, SPM module admin   every office of the division
--   user with Edit on SPM    only the office their login is linked to (+ its B.Os)
--   user with View on SPM    the same office, without changing anything
--   user with no office linked                      nothing
-- =====================================================================

insert into public.modules (key, name, description, enabled, sort) values
  ('spm', 'SPM', 'Half Margin verification and Interest Posting of each sub office, online and offline', true, 8)
on conflict (key) do update set name = excluded.name, description = excluded.description, enabled = true;

-- Two more columns in Office Details, used to recognise a B.O inside the bank files.
alter table public.offices add column if not exists facility_id  text not null default '';  -- BO + 11 digits (HFTI / Long Book)
alter table public.offices add column if not exists finacle_name text not null default '';  -- B.O name in the Last Balance report

-- ---------- Which office a login belongs to ---------------------------

create table if not exists public.spm_users (
  user_id     uuid primary key references public.profiles on delete cascade,
  office_ref  uuid not null references public.offices on delete cascade,
  created_at  timestamptz not null default now()
);
create index if not exists spm_users_office_idx on public.spm_users (office_ref);

create or replace function public.spm_users_check() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from offices o join profiles p on p.division_id = o.division_id
                 where o.id = new.office_ref and p.id = new.user_id and o.office_type in ('SPO', 'HPO')) then
    raise exception 'Choose an S.O or H.O of the same division';
  end if;
  return new;
end $$;
drop trigger if exists spm_users_check on public.spm_users;
create trigger spm_users_check before insert or update on public.spm_users
  for each row execute function public.spm_users_check();

alter table public.spm_users enable row level security;
drop policy if exists spm_users_read   on public.spm_users;
drop policy if exists spm_users_insert on public.spm_users;
drop policy if exists spm_users_update on public.spm_users;
drop policy if exists spm_users_delete on public.spm_users;
create policy spm_users_read   on public.spm_users for select to authenticated using (public.can_see_user(user_id));
create policy spm_users_insert on public.spm_users for insert to authenticated with check (public.can_grant(user_id, 'spm', 'view'));
create policy spm_users_update on public.spm_users for update to authenticated
  using (public.can_grant(user_id, 'spm', 'view')) with check (public.can_grant(user_id, 'spm', 'view'));
create policy spm_users_delete on public.spm_users for delete to authenticated using (public.can_grant(user_id, 'spm', 'view'));

-- May the logged-in user see (1) / change (2) the SPM data of this office?
create or replace function public.spm_can(p_office uuid, p_level int) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((
    select case when l.lvl >= 3 then true
                when l.lvl >= p_level then exists (select 1 from spm_users u where u.user_id = auth.uid() and u.office_ref = o.id)
                else false end
    from offices o cross join lateral (select public.module_level(o.division_id, 'spm') as lvl) l
    where o.id = p_office and o.office_type in ('SPO', 'HPO')), false)
$$;

-- ---------- Who can see which offices (Office Details, Map, every list) ---
--   superadmin                     every division
--   division admin and users       their own division
--   SPM (View / Edit on SPM only)  their own S.O / H.O and the B.Os under it
--   not logged in                  nothing here; the public entry links use their own functions
-- An SPM who was also given another module can read the division's list, because that module
-- needs the office names; Office Details and Map still show only their own offices.

create or replace function public.my_division() returns uuid
language sql stable security definer set search_path = public as $$
  select division_id from profiles where id = auth.uid()
$$;

create or replace function public.is_spm_only() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role = 'user')
     and exists (select 1 from module_access where user_id = auth.uid() and module_key = 'spm' and level in ('view', 'edit'))
     and not exists (select 1 from module_access where user_id = auth.uid() and module_key <> 'spm')
$$;

create or replace function public.my_spm_offices() returns setof uuid
language sql stable security definer set search_path = public as $$
  select o.id
  from spm_users u join offices so on so.id = u.office_ref
  join offices o on o.division_id = so.division_id
   and (o.id = so.id or (o.office_type = 'BPO' and lower(btrim(o.sub_office_name)) = lower(btrim(so.office_name))))
  where u.user_id = auth.uid()
$$;

drop policy if exists offices_read on public.offices;
create policy offices_read on public.offices for select to authenticated using (
  (select public.is_superadmin())
  or (division_id = (select public.my_division())
      and (not (select public.is_spm_only()) or id in (select public.my_spm_offices())))
);
-- Names of the Aadhaar offices for the public daily entry link, which works without a login.
alter view public.aadhar_station_list set (security_invoker = off);

revoke execute on function public.my_division(), public.is_spm_only(), public.my_spm_offices() from public, anon;
grant execute on function public.my_division(), public.is_spm_only(), public.my_spm_offices() to authenticated, service_role;

-- ---------- Records ----------------------------------------------------
-- One row per record, so the website and the tool sync with the same rules.
--   hm       one Half Margin transaction          key: date|transaction|account
--   lb       one Long Book line                   key: date|transaction|account|credit|debit
--   pb       passbook received for interest       key: financial year|account
--   balfile  the current Last Balance file        key: scheme
--   balpart  up to 500 accounts of that file      key: scheme#batch#part
create table if not exists public.spm_records (
  office_ref  uuid not null references public.offices on delete restrict,
  kind        text not null check (kind in ('hm', 'lb', 'pb', 'balfile', 'balpart')),
  key         text not null check (char_length(key) between 1 and 300),
  data        jsonb,
  deleted     boolean not null default false,
  changed_at  timestamptz not null,
  changed_by  uuid references public.profiles on delete set null,
  size        int not null default 0,
  seq         bigint not null,               -- order of saving, for "what is new since my last sync"
  primary key (office_ref, kind, key)
);
create sequence if not exists public.spm_seq;
create index if not exists spm_records_seq_idx on public.spm_records (office_ref, seq);

-- Older version of a passbook entry that was changed or deleted.
create table if not exists public.spm_history (
  id           bigint generated always as identity primary key,
  office_ref   uuid not null references public.offices on delete cascade,
  kind         text not null,
  key          text not null,
  data         jsonb,
  deleted      boolean not null,
  changed_at   timestamptz not null,
  changed_by   uuid,
  replaced_at  timestamptz not null default now()
);

-- Each installed tool and when it last synced.
create table if not exists public.spm_devices (
  office_ref  uuid not null references public.offices on delete cascade,
  device_id   text not null check (char_length(device_id) between 8 and 60),
  user_id     uuid references public.profiles on delete set null,
  version     text not null default '',
  last_sync   timestamptz not null default now(),
  primary key (office_ref, device_id)
);

alter table public.spm_records enable row level security;
alter table public.spm_history enable row level security;
alter table public.spm_devices enable row level security;
drop policy if exists spm_records_read on public.spm_records;
drop policy if exists spm_history_read on public.spm_history;
drop policy if exists spm_devices_read on public.spm_devices;
create policy spm_records_read on public.spm_records for select to authenticated using (public.spm_can(office_ref, 1));
create policy spm_history_read on public.spm_history for select to authenticated using (public.spm_can(office_ref, 1));
create policy spm_devices_read on public.spm_devices for select to authenticated using (public.spm_can(office_ref, 1));
-- No write policies: every change goes through spm_push below.

-- Save changes. p_rows: [{kind, key, data, deleted, changed_at}]. p_now is the
-- sender's clock, so a computer with a wrong date does not win or lose unfairly.
-- The latest change wins; rows that lost are returned as they are on the server.
create or replace function public.spm_push(p_office uuid, p_rows jsonb, p_now timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  r jsonb; v_kind text; v_key text; v_data jsonb; v_del boolean; v_at timestamptz;
  cur spm_records%rowtype; v_shift interval := now() - p_now;
  v_lost jsonb := '[]'; v_schemes text[] := '{}'; s text; f spm_records%rowtype;
begin
  if not public.spm_can(p_office, 2) then raise exception 'You are not allowed to change the SPM data of this office'; end if;
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) > 1000 then raise exception 'Too many records in one request'; end if;
  -- One save at a time per office, so seq always follows the order of saving.
  perform pg_advisory_xact_lock(hashtextextended(p_office::text, 0));

  for r in select value from jsonb_array_elements(p_rows) loop
    v_kind := r ->> 'kind'; v_key := r ->> 'key';
    v_del  := coalesce((r ->> 'deleted')::boolean, false);
    v_data := case when v_del then null else r -> 'data' end;
    v_at   := least((r ->> 'changed_at')::timestamptz + v_shift, now());
    if v_kind = 'balfile' then v_schemes := v_schemes || v_key; end if;
    if octet_length(v_data::text) > 1500000 then raise exception 'A record is too large'; end if;

    select * into cur from spm_records where office_ref = p_office and kind = v_kind and key = v_key;
    if found then
      continue when cur.deleted = v_del and cur.data is not distinct from v_data;
      if cur.changed_at > v_at then
        v_lost := v_lost || jsonb_build_object('kind', cur.kind, 'key', cur.key, 'data', cur.data, 'deleted', cur.deleted, 'changed_at', cur.changed_at);
        continue;
      end if;
      if cur.kind = 'pb' then
        insert into spm_history (office_ref, kind, key, data, deleted, changed_at, changed_by)
        values (cur.office_ref, cur.kind, cur.key, cur.data, cur.deleted, cur.changed_at, cur.changed_by);
      end if;
      update spm_records set data = v_data, deleted = v_del, changed_at = v_at, changed_by = auth.uid(),
             size = coalesce(octet_length(v_data::text), 0), seq = nextval('spm_seq')
      where office_ref = p_office and kind = v_kind and key = v_key;
    else
      insert into spm_records (office_ref, kind, key, data, deleted, changed_at, changed_by, size, seq)
      values (p_office, v_kind, v_key, v_data, v_del, v_at, auth.uid(), coalesce(octet_length(v_data::text), 0), nextval('spm_seq'));
    end if;
  end loop;

  -- A new Last Balance file replaces the older one of that scheme: drop the old accounts.
  foreach s in array v_schemes loop
    select * into f from spm_records where office_ref = p_office and kind = 'balfile' and key = s;
    if found then
      update spm_records set data = null, deleted = true, size = 0, seq = nextval('spm_seq')
      where office_ref = p_office and kind = 'balpart' and not deleted
        and split_part(key, '#', 1) = s
        and (f.deleted or split_part(key, '#', 2) <> f.data ->> 'batch')
        and changed_at <= f.changed_at;
    end if;
  end loop;
  return jsonb_build_object('lost', v_lost);
end $$;

-- What changed after p_after, in parts of about 2 MB.
create or replace function public.spm_pull(p_office uuid, p_after bigint) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_rows jsonb; v_last bigint;
begin
  if not public.spm_can(p_office, 1) then raise exception 'You are not allowed to see the SPM data of this office'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('kind', x.kind, 'key', x.key, 'data', x.data, 'deleted', x.deleted, 'changed_at', x.changed_at) order by x.seq), '[]'), max(x.seq)
    into v_rows, v_last
  from (select t.*, sum(t.size) over (order by t.seq) - t.size as before_size
        from (select * from spm_records where office_ref = p_office and seq > p_after
                and (p_after > 0 or not deleted) order by seq limit 1000) t) x
  where x.before_size < 2000000;
  return jsonb_build_object('rows', v_rows, 'last', coalesce(v_last, p_after),
    'more', exists (select 1 from spm_records where office_ref = p_office and seq > coalesce(v_last, p_after) and (p_after > 0 or not deleted)));
end $$;

-- The tool reports a finished sync; returns the server time to show as "Last sync".
create or replace function public.spm_synced(p_office uuid, p_device text, p_version text) returns timestamptz
language plpgsql security definer set search_path = public as $$
begin
  if not public.spm_can(p_office, 1) then raise exception 'You are not allowed to see the SPM data of this office'; end if;
  insert into spm_devices (office_ref, device_id, user_id, version, last_sync)
  values (p_office, p_device, auth.uid(), left(coalesce(p_version, ''), 20), now())
  on conflict (office_ref, device_id) do update set user_id = excluded.user_id, version = excluded.version, last_sync = now();
  return now();
end $$;

-- An SPM fills the two bank codes of their own office and its B.Os in Office Details.
create or replace function public.spm_set_codes(p_office uuid, p_target uuid, p_facility text, p_finacle text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.spm_can(p_office, 2) then raise exception 'You are not allowed to change this office'; end if;
  if btrim(coalesce(p_facility, '')) !~* '^([A-Z]{2}[0-9]{11})?$' then raise exception 'Facility ID must be like BO followed by 11 digits'; end if;
  update offices b set facility_id = upper(btrim(coalesce(p_facility, ''))), finacle_name = btrim(left(coalesce(p_finacle, ''), 120))
  from offices so
  where so.id = p_office and b.id = p_target and b.division_id = so.division_id
    and (b.id = so.id or (b.office_type = 'BPO' and lower(btrim(b.sub_office_name)) = lower(btrim(so.office_name))));
  if not found then raise exception 'This B.O is not under your office'; end if;
end $$;

-- Office wise position for the division admin.
create or replace function public.spm_overview(p_division uuid)
returns table (office_ref uuid, half_margin bigint, last_half_margin date, accounts bigint, last_balance timestamptz,
               passbooks bigint, last_change timestamptz, tool_sync timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if public.module_level(p_division, 'spm') < 3 then raise exception 'Only the division admin or SPM module admin can see all offices'; end if;
  return query
  select o.id, coalesce(r.hm, 0), r.hm_date, coalesce(r.acc, 0)::bigint, r.bal, coalesce(r.pb, 0), r.chg,
         (select max(d.last_sync) from spm_devices d where d.office_ref = o.id)
  from offices o
  left join lateral (
    select count(*) filter (where x.kind = 'hm') hm,
           max((x.data ->> 'date')::date) filter (where x.kind = 'hm') hm_date,
           sum((x.data ->> 'rows')::int) filter (where x.kind = 'balfile') acc,
           max(x.changed_at) filter (where x.kind = 'balfile') bal,
           count(*) filter (where x.kind = 'pb' and split_part(x.key, '|', 1) = public.fin_year(public.today_ist())) pb,
           max(x.changed_at) chg
    from spm_records x where x.office_ref = o.id and not x.deleted) r on true
  where o.division_id = p_division and o.active and o.office_type in ('SPO', 'HPO');
end $$;

-- ---------- Table access ---------------------------------------------
revoke all on public.spm_users, public.spm_records, public.spm_history, public.spm_devices from anon, authenticated;
grant select, insert, update, delete on public.spm_users to authenticated;
grant select on public.spm_records, public.spm_history, public.spm_devices to authenticated;
grant all on public.spm_users, public.spm_records, public.spm_history, public.spm_devices to service_role;
revoke execute on function public.spm_can(uuid, int), public.spm_push(uuid, jsonb, timestamptz), public.spm_pull(uuid, bigint),
  public.spm_synced(uuid, text, text), public.spm_set_codes(uuid, uuid, text, text), public.spm_overview(uuid) from public, anon;
grant execute on function public.spm_can(uuid, int), public.spm_push(uuid, jsonb, timestamptz), public.spm_pull(uuid, bigint),
  public.spm_synced(uuid, text, text), public.spm_set_codes(uuid, uuid, text, text), public.spm_overview(uuid) to authenticated, service_role;

notify pgrst, 'reload schema';
