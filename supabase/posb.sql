-- =====================================================================
-- POSB: accounts opened and closed, office wise and scheme wise.
-- Run once in Supabase -> SQL Editor AFTER schema.sql, module-access.sql
-- and spm.sql. Safe to run again. No existing data is changed.
--
--   Every "Product Wise A/C Report" is kept with the dates it covers.
--   Files may cover any dates: the portal adds or subtracts them. With files for
--   01-04 to 30-11 and 01-04 to 23-12, December is worked out by itself.
--
--   Who can see / upload: "POSB" View / Edit in Users & Access,
--   plus the division admin.
-- =====================================================================
begin;

insert into public.modules (key, name, description, enabled, sort) values
  ('posb', 'POSB', 'Accounts opened, closed and net addition: targets, sub division, office and scheme wise reports', true, 9)
on conflict (key) do update set name = excluded.name, description = excluded.description, enabled = true;

-- Office Details: the bank's code of the office. SOL ID for S.O / H.O (62170101), branch code for a B.O (P1662).
alter table public.offices add column if not exists bo_code      text not null default '';
alter table public.offices add column if not exists finacle_name text not null default '';
create unique index if not exists offices_bo_code_idx on public.offices (division_id, bo_code) where bo_code <> '';

create table if not exists public.posb_uploads (
  id           uuid primary key default gen_random_uuid(),
  division_id  uuid not null references public.divisions on delete cascade,
  kind         text not null check (kind in ('opened', 'closed')),
  from_date    date not null,
  to_date      date not null,
  file_name    text not null default '',
  row_count    int not null default 0,
  accounts     bigint not null default 0,
  uploaded_by  uuid references public.profiles on delete set null,
  created_at   timestamptz not null default now(),
  check (to_date >= from_date),
  unique (division_id, kind, from_date, to_date)
);

create table if not exists public.posb_rows (
  upload_id    uuid not null references public.posb_uploads on delete cascade,
  division_id  uuid not null references public.divisions on delete cascade,
  code         text not null check (code <> ''),   -- same as offices.bo_code
  name         text not null default '',           -- name in Finacle
  so_name      text not null default '',           -- blank for an S.O / H.O
  counts       jsonb not null default '{}',        -- {"RD": 12, "SSA": 3}, schemes with accounts only
  primary key (upload_id, code)
);

-- month 0 = target of the whole financial year, 1 to 12 = that month.
create table if not exists public.posb_targets (
  division_id  uuid not null references public.divisions on delete cascade,
  office_ref   uuid not null references public.offices on delete cascade,
  fin_year     text not null check (fin_year ~ '^\d{4}_\d{4}$'),
  month        int not null default 0 check (month between 0 and 12),
  target       int not null check (target >= 0),
  updated_at   timestamptz not null default now(),
  primary key (office_ref, fin_year, month)
);
create index if not exists posb_targets_div_idx on public.posb_targets (division_id, fin_year);

-- ---------- Security rules: View = read, Edit = upload / targets ------
-- No insert policy on uploads and rows: files come in only through posb_save below.
alter table public.posb_uploads enable row level security;
alter table public.posb_rows    enable row level security;
alter table public.posb_targets enable row level security;
drop policy if exists posb_uploads_read   on public.posb_uploads;
drop policy if exists posb_uploads_delete on public.posb_uploads;
drop policy if exists posb_rows_read      on public.posb_rows;
drop policy if exists posb_targets_read   on public.posb_targets;
drop policy if exists posb_targets_write  on public.posb_targets;
create policy posb_uploads_read   on public.posb_uploads for select to authenticated using (public.can_view_module(division_id, 'posb'));
create policy posb_uploads_delete on public.posb_uploads for delete to authenticated using (public.can_edit_module(division_id, 'posb'));
create policy posb_rows_read      on public.posb_rows    for select to authenticated using (public.can_view_module(division_id, 'posb'));
create policy posb_targets_read   on public.posb_targets for select to authenticated using (public.can_view_module(division_id, 'posb'));
create policy posb_targets_write  on public.posb_targets for all to authenticated
  using (public.can_edit_module(division_id, 'posb'))
  with check (public.can_edit_module(division_id, 'posb')
              and exists (select 1 from public.offices o where o.id = office_ref and o.division_id = posb_targets.division_id));

-- ---------- Save the files of one period (all or nothing) --------------
-- p_files: [{kind, file, rows: [{code, name, so_name, counts}]}]
-- p_links: [{office, code, name}] offices whose code / Finacle name is filled in Office Details.
create or replace function public.posb_save(p_division uuid, p_from date, p_to date, p_files jsonb, p_links jsonb default '[]', p_replace boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare
  f jsonb;
  v_id uuid;
begin
  if not public.can_edit_module(p_division, 'posb') then raise exception 'You do not have Edit access to POSB'; end if;
  if p_from is null or p_to is null or p_to < p_from then raise exception 'Give a correct From and To date'; end if;
  if p_to > public.today_ist() then raise exception 'To date cannot be in the future'; end if;
  if public.fin_year(p_from) <> public.fin_year(p_to) then raise exception 'From and To date must be in the same financial year'; end if;
  if jsonb_typeof(p_files) is distinct from 'array' or jsonb_array_length(p_files) = 0 then raise exception 'No file given'; end if;
  perform pg_advisory_xact_lock(hashtext('posb:' || p_division));

  for f in select value from jsonb_array_elements(p_files) loop
    if jsonb_typeof(f -> 'rows') is distinct from 'array' or jsonb_array_length(f -> 'rows') = 0 then raise exception 'The file has no offices'; end if;
    if p_replace then
      delete from posb_uploads where division_id = p_division and kind = f ->> 'kind' and from_date = p_from and to_date = p_to;
    elsif exists (select 1 from posb_uploads where division_id = p_division and kind = f ->> 'kind' and from_date = p_from and to_date = p_to) then
      raise exception 'Accounts % for these dates are already uploaded', f ->> 'kind';
    end if;
    insert into posb_uploads (division_id, kind, from_date, to_date, file_name, uploaded_by)
    values (p_division, f ->> 'kind', p_from, p_to, coalesce(f ->> 'file', ''), auth.uid()) returning id into v_id;
    insert into posb_rows (upload_id, division_id, code, name, so_name, counts)
    select v_id, p_division, upper(btrim(r.code)), btrim(coalesce(r.name, '')), btrim(coalesce(r.so_name, '')), coalesce(r.counts, '{}')
    from jsonb_to_recordset(f -> 'rows') as r(code text, name text, so_name text, counts jsonb);
    update posb_uploads u set
      row_count = (select count(*) from posb_rows where upload_id = v_id),
      accounts  = (select coalesce(sum(c.value::int), 0) from posb_rows r cross join lateral jsonb_each_text(r.counts) c where r.upload_id = v_id)
    where u.id = v_id;
  end loop;

  update offices o set bo_code = upper(btrim(l.code)), finacle_name = btrim(left(l.name, 120))
  from jsonb_to_recordset(coalesce(p_links, '[]')) as l(office uuid, code text, name text)
  where o.id = l.office and o.division_id = p_division and btrim(coalesce(l.code, '')) <> '';
end $$;

-- ---------- Access ---------------------------------------------------
grant select, delete on public.posb_uploads to authenticated;
grant select on public.posb_rows to authenticated;
grant select, insert, update, delete on public.posb_targets to authenticated;
grant all on public.posb_uploads, public.posb_rows, public.posb_targets to service_role;
revoke execute on function public.posb_save(uuid, date, date, jsonb, jsonb, boolean) from public, anon;
grant execute on function public.posb_save(uuid, date, date, jsonb, jsonb, boolean) to authenticated, service_role;

commit;
notify pgrst, 'reload schema';
