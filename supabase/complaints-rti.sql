-- =====================================================================
-- COMPLAINTS & RTI registers
-- Run once in Supabase -> SQL Editor AFTER schema.sql and module-access.sql.
-- Safe to run again.
--
--   Complaints: received (manual / mail / phone / social media), forwarded to the
--   sub-division / office, followed up with reminders, replied and settled.
--   RTI: applications received, forwarded to branch / offices, replied.
--   Due date = date of receipt + 29 days (30 days counting the day of receipt),
--   filled in automatically when left blank.
--
--   Who can see / change: "Complaints & RTI" View / Edit in Users & Access,
--   plus the division admin.
-- =====================================================================

insert into public.modules (key, name, description, enabled, sort) values
  ('ccc', 'Complaints & RTI', 'Complaint and RTI registers: forwarding, reminders, replies, pending and monthly reports', true, 5)
on conflict (key) do update set name = excluded.name, description = excluded.description, enabled = true;

create table if not exists public.ccc_complaints (
  id              uuid primary key default gen_random_uuid(),
  division_id     uuid not null references public.divisions on delete cascade,
  receipt_date    date not null,
  mode            text not null default '',   -- Manual / Mail / Telephonic conversation / Social media
  received_from   text not null default '',   -- RO / Complainant / Verbal
  ro_file_no      text not null default '',
  complainant     text not null check (char_length(btrim(complainant)) >= 2),
  contact_no      text not null default '',
  nature          text not null default '',   -- Booking issue / Article not delivered ...
  do_case_no      text not null default '',   -- DO/1, DO/2 ... (given automatically when blank)
  forwarded_to    text not null default '',
  forwarded_date  date,
  due_date        date,
  reminder_on     date,                       -- last reminder sent
  sd_reply_on     date,                       -- reply received from sub-division
  replied_on      date,                       -- reply sent to RO / complainant
  settled_on      date,
  remarks         text not null default '',
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists ccc_complaints_div_idx on public.ccc_complaints (division_id, receipt_date);
create unique index if not exists ccc_complaints_case_uniq on public.ccc_complaints (division_id, upper(btrim(do_case_no)))
  where btrim(do_case_no) <> '';

create table if not exists public.ccc_rti (
  id                 uuid primary key default gen_random_uuid(),
  division_id        uuid not null references public.divisions on delete cascade,
  receipt_date       date not null,
  received_from      text not null default '',   -- RO / RTI applicant
  ro_file_no         text not null default '',
  applicant          text not null check (char_length(btrim(applicant)) >= 2),
  branch             text not null default '',   -- branch dealt: SB / PLI / Establishment ...
  forwarded_to       text not null default '',
  forwarded_date     date,
  reply_received_on  date,
  due_date           date,
  replied_on         date,
  remarks            text not null default '',
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index if not exists ccc_rti_div_idx on public.ccc_rti (division_id, receipt_date);

-- Due date and DO case number defaults.
create or replace function public.ccc_complaint_defaults() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.due_date is null then new.due_date := new.receipt_date + 29; end if;
  new.do_case_no := btrim(coalesce(new.do_case_no, ''));
  if tg_op = 'INSERT' and new.do_case_no = '' then
    perform pg_advisory_xact_lock(hashtext('ccc_complaints:' || new.division_id));
    select 'DO/' || (coalesce(max((substring(do_case_no from '(?i)^DO/(\d+)$'))::int), 0) + 1)
      into new.do_case_no from ccc_complaints where division_id = new.division_id;
  end if;
  if tg_op = 'UPDATE' then new.updated_at := now(); end if;
  return new;
end $$;
drop trigger if exists ccc_complaint_defaults on public.ccc_complaints;
create trigger ccc_complaint_defaults before insert or update on public.ccc_complaints
  for each row execute function public.ccc_complaint_defaults();

create or replace function public.ccc_rti_defaults() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.due_date is null then new.due_date := new.receipt_date + 29; end if;
  if tg_op = 'UPDATE' then new.updated_at := now(); end if;
  return new;
end $$;
drop trigger if exists ccc_rti_defaults on public.ccc_rti;
create trigger ccc_rti_defaults before insert or update on public.ccc_rti
  for each row execute function public.ccc_rti_defaults();

-- ---------- Security rules (View = read, Edit = add / change / delete) ----
create or replace function pg_temp.ccc_policies(t text) returns void language plpgsql as $$
begin
  execute format('alter table public.%I enable row level security', t);
  execute format('drop policy if exists %I on public.%I', t || '_read', t);
  execute format('drop policy if exists %I on public.%I', t || '_insert', t);
  execute format('drop policy if exists %I on public.%I', t || '_update', t);
  execute format('drop policy if exists %I on public.%I', t || '_delete', t);
  execute format('create policy %I on public.%I for select to authenticated using (public.can_view_module(division_id, ''ccc''))', t || '_read', t);
  execute format('create policy %I on public.%I for insert to authenticated with check (public.can_edit_module(division_id, ''ccc''))', t || '_insert', t);
  execute format('create policy %I on public.%I for update to authenticated using (public.can_edit_module(division_id, ''ccc'')) with check (public.can_edit_module(division_id, ''ccc''))', t || '_update', t);
  execute format('create policy %I on public.%I for delete to authenticated using (public.can_edit_module(division_id, ''ccc''))', t || '_delete', t);
end $$;
select pg_temp.ccc_policies('ccc_complaints');
select pg_temp.ccc_policies('ccc_rti');

-- ---------- Access ---------------------------------------------------
grant select, insert, update, delete on public.ccc_complaints, public.ccc_rti to authenticated;
grant all on public.ccc_complaints, public.ccc_rti to service_role;

notify pgrst, 'reload schema';
