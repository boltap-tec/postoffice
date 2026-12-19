-- =====================================================================
-- BOOKING ANALYSIS: office-wise, product-wise booking figures.
-- Run once in Supabase -> SQL Editor AFTER schema.sql and module-access.sql.
-- Safe to run again. No existing data is changed.
--
--   Every uploaded file is kept with the dates it covers: one day
--   (from = to) or a period such as a whole month. Two uploads of a division
--   can never cover the same day, so nothing is counted twice.
--
--   Who can see / upload: "Booking Analysis" View / Edit in Users & Access,
--   plus the division admin.
-- =====================================================================
begin;

insert into public.modules (key, name, description, enabled, sort) values
  ('booking', 'Booking Analysis', 'Articles booked and revenue: product, sub division and office wise, growth and nil booking offices', true, 6)
on conflict (key) do update set name = excluded.name, description = excluded.description, enabled = true;

create table if not exists public.booking_uploads (
  id           uuid primary key default gen_random_uuid(),
  division_id  uuid not null references public.divisions on delete cascade,
  from_date    date not null,
  to_date      date not null,
  file_name    text not null default '',
  row_count    int not null default 0,
  articles     bigint not null default 0,
  postage      numeric(14,2) not null default 0,
  total_amount numeric(14,2) not null default 0,
  uploaded_by  uuid references public.profiles on delete set null,
  created_at   timestamptz not null default now(),
  check (to_date >= from_date)
);
create index if not exists booking_uploads_div_idx on public.booking_uploads (division_id, from_date);

create table if not exists public.booking_rows (
  upload_id     uuid not null references public.booking_uploads on delete cascade,
  division_id   uuid not null references public.divisions on delete cascade,
  office_id     text not null,              -- same ID as offices.office_id (Office_Apt_ID)
  office_name   text not null default '',
  sub_division  text not null default '',
  product       text not null,
  articles      int not null default 0 check (articles >= 0),
  postage       numeric(14,2) not null default 0,
  vas           numeric(14,2) not null default 0,
  tax           numeric(14,2) not null default 0,
  fm_charges    numeric(14,2) not null default 0,
  ps_charges    numeric(14,2) not null default 0,
  ss_charges    numeric(14,2) not null default 0,
  total_amount  numeric(14,2) not null default 0,
  avg_weight    numeric(12,2) not null default 0,
  primary key (upload_id, office_id, product)
);

-- ---------- Security rules: View = read, Edit = upload / delete -------
-- No insert / update policy: data comes in only through booking_save below.
alter table public.booking_uploads enable row level security;
alter table public.booking_rows    enable row level security;
drop policy if exists booking_uploads_read   on public.booking_uploads;
drop policy if exists booking_uploads_delete on public.booking_uploads;
drop policy if exists booking_rows_read      on public.booking_rows;
create policy booking_uploads_read   on public.booking_uploads for select to authenticated using (public.can_view_module(division_id, 'booking'));
create policy booking_uploads_delete on public.booking_uploads for delete to authenticated using (public.can_edit_module(division_id, 'booking'));
create policy booking_rows_read      on public.booking_rows    for select to authenticated using (public.can_view_module(division_id, 'booking'));

-- ---------- Save one file (all or nothing) ----------------------------
-- Uploads lying fully inside the new dates are replaced only when p_replace is true.
-- An upload that sticks out of the new dates cannot be split, so it must be deleted first.
create or replace function public.booking_save(p_division uuid, p_from date, p_to date, p_file text, p_rows jsonb, p_replace boolean default false)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_hit record;
begin
  if not public.can_edit_module(p_division, 'booking') then raise exception 'You do not have Edit access to Booking Analysis'; end if;
  if p_from is null or p_to is null or p_to < p_from then raise exception 'Give a correct From and To date'; end if;
  if p_to > public.today_ist() then raise exception 'Booking date cannot be in the future'; end if;
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) = 0 then raise exception 'The file has no booking rows'; end if;

  perform pg_advisory_xact_lock(hashtext('booking:' || p_division));
  select * into v_hit from booking_uploads
    where division_id = p_division and from_date <= p_to and to_date >= p_from and not (from_date >= p_from and to_date <= p_to)
    order by from_date limit 1;
  if found then
    raise exception 'These dates are already part of the upload for % to %', to_char(v_hit.from_date, 'DD-MM-YYYY'), to_char(v_hit.to_date, 'DD-MM-YYYY');
  end if;
  if p_replace then
    delete from booking_uploads where division_id = p_division and from_date >= p_from and to_date <= p_to;
  elsif exists (select 1 from booking_uploads where division_id = p_division and from_date >= p_from and to_date <= p_to) then
    raise exception 'Data for these dates is already uploaded';
  end if;

  insert into booking_uploads (division_id, from_date, to_date, file_name, uploaded_by)
  values (p_division, p_from, p_to, coalesce(p_file, ''), auth.uid()) returning id into v_id;

  insert into booking_rows (upload_id, division_id, office_id, office_name, sub_division, product, articles, postage, vas, tax, fm_charges, ps_charges, ss_charges, total_amount, avg_weight)
  select v_id, p_division, btrim(r.office_id), coalesce(r.office_name, ''), coalesce(r.sub_division, ''), btrim(r.product), coalesce(r.articles, 0),
         coalesce(r.postage, 0), coalesce(r.vas, 0), coalesce(r.tax, 0), coalesce(r.fm_charges, 0), coalesce(r.ps_charges, 0), coalesce(r.ss_charges, 0),
         coalesce(r.total_amount, 0), coalesce(r.avg_weight, 0)
  from jsonb_to_recordset(p_rows) as r(office_id text, office_name text, sub_division text, product text, articles int, postage numeric, vas numeric,
         tax numeric, fm_charges numeric, ps_charges numeric, ss_charges numeric, total_amount numeric, avg_weight numeric);

  update booking_uploads u set row_count = s.n, articles = s.a, postage = s.p, total_amount = s.t
  from (select count(*) n, sum(articles) a, sum(postage) p, sum(total_amount) t from booking_rows where upload_id = v_id) s
  where u.id = v_id;
  return v_id;
end $$;

-- ---------- Reports (read through the rules above) --------------------
-- Both count only uploads lying fully inside the dates asked for.
create or replace function public.booking_totals(p_division uuid, p_from date, p_to date)
returns table (office_id text, product text, office_name text, sub_division text, articles bigint, postage numeric, total_amount numeric)
language sql stable set search_path = public as $$
  select r.office_id, r.product, max(r.office_name), max(r.sub_division), sum(r.articles)::bigint, sum(r.postage), sum(r.total_amount)
  from booking_rows r join booking_uploads u on u.id = r.upload_id
  where u.division_id = p_division and u.from_date >= p_from and u.to_date <= p_to
  group by r.office_id, r.product
$$;

create or replace function public.booking_trend(p_division uuid, p_from date, p_to date)
returns table (upload_id uuid, product text, articles bigint, postage numeric, total_amount numeric)
language sql stable set search_path = public as $$
  select r.upload_id, r.product, sum(r.articles)::bigint, sum(r.postage), sum(r.total_amount)
  from booking_rows r join booking_uploads u on u.id = r.upload_id
  where u.division_id = p_division and u.from_date >= p_from and u.to_date <= p_to
  group by r.upload_id, r.product
$$;

-- ---------- Access ---------------------------------------------------
grant select, delete on public.booking_uploads to authenticated;
grant select on public.booking_rows to authenticated;
grant all on public.booking_uploads, public.booking_rows to service_role;
revoke execute on function public.booking_save(uuid, date, date, text, jsonb, boolean), public.booking_totals(uuid, date, date), public.booking_trend(uuid, date, date) from public, anon;
grant execute on function public.booking_save(uuid, date, date, text, jsonb, boolean), public.booking_totals(uuid, date, date), public.booking_trend(uuid, date, date) to authenticated, service_role;

commit;
notify pgrst, 'reload schema';
