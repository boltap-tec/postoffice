-- =====================================================================
-- SYSTEM ADMIN: IT ASSET DESK (hardware inventory)
-- Run once in Supabase -> SQL Editor after schema.sql. Safe to run again.
-- Replaces the AppSheet app "Arul_Hardware_Det_Karur"
-- (Google Sheet Arul_App_Hardware_Maintainance).
-- =====================================================================

insert into public.modules (key, name, description, enabled, sort) values
  ('system_admin', 'System Admin', 'IT Asset Desk: computers, printers, Aadhaar kits, network, service and reports', true, 3)
on conflict (key) do update set name = excluded.name, description = excluded.description, enabled = excluded.enabled;

-- Pick lists ---------------------------------------------------------
create table if not exists public.it_categories (
  id           uuid primary key default gen_random_uuid(),
  division_id  uuid not null references public.divisions on delete cascade,
  name         text not null,                    -- CPU, Printer, UPS…
  unique (division_id, name)
);

create table if not exists public.it_statuses (
  id           uuid primary key default gen_random_uuid(),
  division_id  uuid not null references public.divisions on delete cascade,
  name         text not null,                    -- Working_Status values
  kind         text not null default 'other' check (kind in ('working', 'faulty', 'stock', 'condemned', 'other')),
  unique (division_id, name)
);

-- Assets (Inventory_Details) -----------------------------------------
create table if not exists public.it_assets (
  id                  uuid primary key default gen_random_uuid(),
  division_id         uuid not null references public.divisions on delete cascade,
  asset_code          text not null,             -- old ID: SERIAL-Category-Make
  office_ref          uuid references public.offices on delete set null,
  office_name         text not null default '',  -- as typed in the sheet (kept if no office matched)
  category            text not null default '',
  branch              text not null default '',
  make                text not null default '',
  model               text not null default '',
  serial_no           text not null default '',
  processor           text not null default '',
  ram                 text not null default '',
  hard_disk           text not null default '',
  os                  text not null default '',
  mac_address         text not null default '',
  ip_config           text not null default '',
  status              text not null default '',
  cost                numeric(12,2) not null default 0,
  supply_date         date,
  install_date        date,
  warranty_period     text not null default '',
  amc                 text not null default '',
  specification       text not null default '',
  repair_replacement  text not null default '',
  remarks             text not null default '',
  updated_by          text not null default '',
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (division_id, asset_code)
);
create index if not exists it_assets_office_idx on public.it_assets (division_id, office_ref);
create index if not exists it_assets_serial_idx on public.it_assets (division_id, serial_no);

create or replace function public.it_touch() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;
drop trigger if exists it_assets_touch on public.it_assets;
create trigger it_assets_touch before update on public.it_assets for each row execute function public.it_touch();

-- History tables: all point to an asset ------------------------------
create table if not exists public.it_services (           -- Service_Details
  id            uuid primary key default gen_random_uuid(),
  division_id   uuid not null references public.divisions on delete cascade,
  legacy_code   text,                                      -- Ref from the sheet
  asset_ref     uuid not null references public.it_assets on delete cascade,
  service_date  date not null,
  description   text not null default '',
  spare_cost    numeric(12,2) not null default 0,
  service_cost  numeric(12,2) not null default 0,
  total         numeric(12,2) generated always as (spare_cost + service_cost) stored,
  entered_by    text not null default '',
  created_at    timestamptz not null default now(),
  unique (division_id, legacy_code)
);

create table if not exists public.it_refills (            -- Refill_Details
  id            uuid primary key default gen_random_uuid(),
  division_id   uuid not null references public.divisions on delete cascade,
  legacy_code   text,
  asset_ref     uuid not null references public.it_assets on delete cascade,
  refill_date   date not null,
  description   text not null default '',
  cost          numeric(12,2) not null default 0,
  pages         int not null default 0,
  entered_by    text not null default '',
  created_at    timestamptz not null default now(),
  unique (division_id, legacy_code)
);

create table if not exists public.it_transfers (          -- Diversion_Details
  id              uuid primary key default gen_random_uuid(),
  division_id     uuid not null references public.divisions on delete cascade,
  legacy_code     text,
  asset_ref       uuid not null references public.it_assets on delete cascade,
  transfer_date   date not null,
  from_office     text not null default '',
  to_office_ref   uuid references public.offices on delete set null,
  to_office       text not null default '',
  remarks         text not null default '',
  entered_by      text not null default '',
  created_at      timestamptz not null default now(),
  unique (division_id, legacy_code)
);

create table if not exists public.it_status_changes (     -- Status_Change
  id            uuid primary key default gen_random_uuid(),
  division_id   uuid not null references public.divisions on delete cascade,
  legacy_code   text,
  asset_ref     uuid not null references public.it_assets on delete cascade,
  change_date   date not null,
  status_from   text not null default '',
  status_to     text not null default '',
  remarks       text not null default '',
  entered_by    text not null default '',
  created_at    timestamptz not null default now(),
  unique (division_id, legacy_code)
);

-- Office-level records ----------------------------------------------
create table if not exists public.it_requirements (       -- Requirements
  id            uuid primary key default gen_random_uuid(),
  division_id   uuid not null references public.divisions on delete cascade,
  legacy_code   text,
  office_ref    uuid references public.offices on delete set null,
  office_name   text not null default '',
  requirement   text not null default '',
  status        text not null default 'Pending' check (status in ('Pending', 'Completed')),
  created_at    timestamptz not null default now(),
  unique (division_id, legacy_code)
);

create table if not exists public.it_aadhaar_kits (       -- Adhar_Status (latest state per station)
  id              uuid primary key default gen_random_uuid(),
  division_id     uuid not null references public.divisions on delete cascade,
  office_ref      uuid references public.offices on delete set null,
  office_name     text not null default '',
  station         text not null default '',
  working_status  text not null default 'Working',  -- Working / Not_Working / Spare
  camera          text not null default 'Working',
  iris            text not null default 'Working',
  printer         text not null default 'Working',
  link_4g         text not null default 'Working',
  remarks         text not null default '',
  updated_by      text not null default '',
  updated_at      timestamptz not null default now(),
  unique (division_id, office_name, station)
);
drop trigger if exists it_kits_touch on public.it_aadhaar_kits;
create trigger it_kits_touch before update on public.it_aadhaar_kits for each row execute function public.it_touch();

create table if not exists public.it_network (            -- Network_Status
  id                   uuid primary key default gen_random_uuid(),
  division_id          uuid not null references public.divisions on delete cascade,
  office_ref           uuid references public.offices on delete set null,
  office_name          text not null default '',
  facility_id          text not null default '',
  weg_code             text not null default '',
  network_condition    text not null default 'Working',      -- Working / Not_Working
  nsp1_status          text not null default 'Working',      -- Working / Not_Working / Not_Available
  nsp2_status          text not null default 'Not_Available',
  nsp2_type            text not null default '',             -- RF / Dongle
  nsp1_contact_person  text not null default '',
  nsp1_contact_no      text not null default '',
  remarks              text not null default '',
  updated_at           timestamptz not null default now(),
  unique (division_id, office_name)
);
drop trigger if exists it_network_touch on public.it_network;
create trigger it_network_touch before update on public.it_network for each row execute function public.it_touch();

create table if not exists public.it_office_updates (     -- Inventory_last_Updated
  division_id    uuid not null references public.divisions on delete cascade,
  office_name    text not null,
  office_ref     uuid references public.offices on delete set null,
  last_updated   date not null,
  primary key (division_id, office_name)
);

create table if not exists public.it_tasks (              -- Work_To_be_Done
  id              uuid primary key default gen_random_uuid(),
  division_id     uuid not null references public.divisions on delete cascade,
  legacy_code     text,
  task_date       date not null default current_date,
  office_name     text not null default '',
  purpose         text not null default '',
  status          text not null default 'Not_Completed' check (status in ('Not_Completed', 'Completed')),
  remarks         text not null default '',
  steps_done      text not null default '',
  completed_date  date,
  created_at      timestamptz not null default now(),
  unique (division_id, legacy_code)
);

create table if not exists public.it_issues (             -- Karur Division- Technical Issue (Google Form)
  id            uuid primary key default gen_random_uuid(),
  division_id   uuid not null references public.divisions on delete cascade,
  legacy_code   text,                                      -- Response ID
  reported_at   timestamptz not null default now(),
  office_name   text not null default '',
  account_office text not null default '',
  description   text not null default '',
  facility_id   text not null default '',
  profit_centre text not null default '',
  mobile        text not null default '',
  email         text not null default '',
  status        text not null default 'Open' check (status in ('Open', 'Resolved')),
  action_taken  text not null default '',
  created_at    timestamptz not null default now(),
  unique (division_id, legacy_code)
);

-- Access: only the division's admin (and superadmin) ------------------
do $$
declare t text;
begin
  foreach t in array array['it_categories','it_statuses','it_assets','it_services','it_refills','it_transfers',
                           'it_status_changes','it_requirements','it_aadhaar_kits','it_network','it_office_updates',
                           'it_tasks','it_issues'] loop
    execute format('alter table public.%s enable row level security', t);
    execute format('drop policy if exists %1$s_admin on public.%1$s', t);
    execute format('create policy %1$s_admin on public.%1$s for all to authenticated
                    using (public.can_manage_division(division_id)) with check (public.can_manage_division(division_id))', t);
    execute format('grant select, insert, update, delete on public.%s to authenticated', t);
    execute format('grant all on public.%s to service_role', t);
  end loop;
end $$;
