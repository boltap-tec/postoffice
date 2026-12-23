-- Aadhaar centres (Station IDs) for Karur Division: 33 kits in 31 offices (Karur H.O and Kulittalai H.O have two each).
-- Source: karur_adhar kit.xlsx
-- Run after supabase/seed-karur-offices.sql, in Supabase -> SQL Editor.
-- Safe to run again: existing stations and their entries are kept, nothing is duplicated.

do $$
declare
  v_div uuid;
  v_found int;
  v_stations int;
begin
  select id into v_div from public.divisions where slug = 'karur' or name ilike 'karur division' order by (slug = 'karur') desc limit 1;
  if v_div is null then
    raise exception 'Karur division not found (link name karur).';
  end if;

  create temp table _krr_stations (office_id text, station_id text) on commit drop;
  insert into _krr_stations values
    ('29661916', '12289'),  -- Aravakurichi S.O (Desktop kit)
    ('29661917', '12283'),  -- Chinnadharapuram S.O (Desktop kit)
    ('29661936', '12181'),  -- Pallapatti Bazaar S.O (Desktop kit)
    ('29661937', '12173'),  -- Pallapatti S.O (Karur) (Desktop kit)
    ('29661939', '12182'),  -- Paramathi (Karur) S.O (Desktop kit)
    ('29661957', '12281'),  -- Velliyanai S.O (Desktop kit)
    ('29360072', '12197'),  -- Karur H.O (Desktop kit)
    ('29360072', '12204'),  -- Karur H.O (Desktop kit)
    ('29661940', '12183'),  -- Pasupathipalayam S.O (Desktop kit)
    ('29661941', '12184'),  -- Pugalur Sugar Factory S.O (Desktop kit)
    ('29661942', '12185'),  -- Puliyur Cement Factory S.O (Desktop kit)
    ('29661945', '12301'),  -- Sengunthapuram S.O (Desktop kit)
    ('29661947', '12226'),  -- Thanthonimalai S.O (Desktop kit)
    ('29661952', '12179'),  -- Tirumanilaiyur S.O (Desktop kit)
    ('29661956', '12300'),  -- Velayuthampalayam S.O (Desktop kit)
    ('29661958', '12191'),  -- Vengamedu S.O (Desktop kit)
    ('29661918', '12223'),  -- Chinthamanipatti S.O (Desktop kit)
    ('29661926', '12220'),  -- Krishnarayapuram S.O (Desktop kit)
    ('29360073', '12199'),  -- Kulittalai H.O (Desktop kit)
    ('29360073', '12293'),  -- Kulittalai H.O (Desktop kit)
    ('29661928', '12219'),  -- Lalapet S.O (Desktop kit)
    ('29661934', '12280'),  -- Nungavaram S.O (Desktop kit)
    ('29661938', '12207'),  -- Panjapatti S.O (Desktop kit)
    ('29661950', '12172'),  -- Thogaimalai S.O (Desktop kit)
    ('29661919', '12194'),  -- Elangakurichi S.O (Desktop kit)
    ('29661925', '12203'),  -- Kovilpatti S.O (Desktop kit)
    ('29661929', '12206'),  -- Manaparai S.O (Desktop kit)
    ('29661930', '12217'),  -- Manjampatti S.O (Desktop kit)
    ('29661935', '12214'),  -- Palakurichi S.O (Desktop kit)
    ('29661943', '12216'),  -- Puthanatham S.O (Desktop kit)
    ('29661948', '12205'),  -- Tharagampatti S.O (Desktop kit)
    ('29661951', '12282'),  -- Thuvarankurichi S.O (Desktop kit)
    ('29661954', '12202')   -- Vaiyampatti S.O (Desktop kit)
  ;

  select count(*) into v_found from _krr_stations s
  join public.offices o on o.division_id = v_div and o.office_id = s.office_id;
  if v_found <> 33 then
    raise exception 'Only % of 33 kits matched an office. Run seed-karur-offices.sql first.', v_found;
  end if;

  insert into public.aadhar_stations (division_id, office_ref, station_id)
  select v_div, o.id, s.station_id
  from _krr_stations s
  join public.offices o on o.division_id = v_div and o.office_id = s.office_id
  on conflict (office_ref, station_id) do nothing;
  get diagnostics v_stations = row_count;
  raise notice 'New Aadhaar stations: %', v_stations;
end $$;

-- Check: should list 33 kits
select o.sub_division, o.office_id, o.office_name, s.station_id
from public.aadhar_stations s
join public.offices o on o.id = s.office_ref
join public.divisions d on d.id = s.division_id and d.slug = 'karur'
order by o.sub_division, o.office_name, s.station_id;
