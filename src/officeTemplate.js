// ONE common office template for every module (Aadhaar, Stock Branch, ...).
// Column names match the Office_Details sheet already used in the division.
import { pick } from './excel'
import { fetchAll } from './utils'

export const OFFICE_COLUMNS = [
  { key: 'office_id', header: 'Office_Apt_ID', alt: ['Office_ID', 'Office_Id', 'Facility_ID', 'Office_Code'], required: true },
  { key: 'office_name', header: 'Office_Name', alt: ['Office'], required: true },
  { key: 'office_type', header: 'Office_Type', alt: [] },
  { key: 'office_address', header: 'Office_Address', alt: ['Address'] },
  { key: 'office_pincode', header: 'Office_Pincode', alt: ['Pincode', 'PIN'] },
  { key: 'sub_office_name', header: 'Sub_Office_Name', alt: ['SO_Name', 'Account_Office'] },
  { key: 'sub_division', header: 'Sub_Division_Name', alt: ['Sub_Division', 'SubDivision'] },
  { key: 'head_office_name', header: 'Head_Office_Name', alt: ['HO_Name', 'Head_Office'] },
  { key: 'division_name', header: 'Division_Name', alt: ['Division'], virtual: true },
  { key: 'office_incharge_designation', header: 'Office_Incharge_Designation', alt: ['Designation'] },
  { key: 'office_incharge_name', header: 'Office_Incharge_Name', alt: ['Incharge_Name'] },
  { key: 'office_incharge_mobile', header: 'Office_Incharge_Mobile', alt: ['Mobile', 'contact_number'] },
  { key: 'aadhar_stations', header: 'Aadhaar_Station_ID', alt: ['Station_ID', 'StationID', 'Aadhar_Station_ID'], virtual: true },
]

export const SAMPLE_ROW = {
  office_id: '29102465', office_name: 'Adukkam B.O', office_type: 'BPO', office_address: 'Adukkampatti, Adukkam BO',
  office_pincode: '637411', sub_office_name: 'Semmedu S.O', sub_division: 'Namakkal East Sub Division',
  head_office_name: 'Namakkal H.O', division_name: 'Namakkal', office_incharge_designation: 'BPM',
  office_incharge_name: '', office_incharge_mobile: '9400000000', aadhar_stations: '',
}

export const OFFICE_TYPES = ['HPO', 'SPO', 'BPO', 'SDO', 'PDN']

// Turn spreadsheet rows into office records. Rows with the same Office_Apt_ID are merged,
// and all their Aadhaar station IDs are collected (comma separated also allowed).
export function parseOfficeRows(rows) {
  const byId = new Map()
  let skipped = 0
  for (const r of rows) {
    const rec = {}
    for (const c of OFFICE_COLUMNS) rec[c.key] = pick(r, c.header, ...c.alt)
    if (!rec.office_id || !rec.office_name) { skipped++; continue }
    const stations = rec.aadhar_stations.split(/[,;/]/).map((s) => s.trim()).filter(Boolean)
    const prev = byId.get(rec.office_id)
    if (prev) { prev.stations.push(...stations); skipped++ } else byId.set(rec.office_id, { ...rec, stations })
  }
  for (const o of byId.values()) o.stations = [...new Set(o.stations)]
  return { offices: [...byId.values()], skipped }
}

export function toDbOffice(o, divisionId) {
  const row = { division_id: divisionId, active: true }
  for (const c of OFFICE_COLUMNS) if (!c.virtual) row[c.key] = o[c.key] ?? ''
  return row
}

// Save offices (insert or update by Office_Apt_ID) plus their Aadhaar stations.
export async function importOffices(supabase, divisionId, offices) {
  for (let i = 0; i < offices.length; i += 500) {
    const { error } = await supabase.from('offices')
      .upsert(offices.slice(i, i + 500).map((o) => toDbOffice(o, divisionId)), { onConflict: 'division_id,office_id' })
    if (error) throw error
  }
  const withStations = offices.filter((o) => o.stations?.length)
  if (withStations.length) {
    const saved = await fetchAll(() => supabase.from('offices').select('id, office_id').eq('division_id', divisionId).order('id'))
    const idOf = Object.fromEntries(saved.map((o) => [o.office_id, o.id]))
    const stations = withStations.flatMap((o) => o.stations.map((s) => ({ division_id: divisionId, office_ref: idOf[o.office_id], station_id: s, active: true })))
    for (let i = 0; i < stations.length; i += 500) {
      const { error } = await supabase.from('aadhar_stations').upsert(stations.slice(i, i + 500), { onConflict: 'office_ref,station_id' })
      if (error) throw error
    }
  }
  return offices.length
}
