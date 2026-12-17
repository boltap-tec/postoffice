import { useState } from 'react'
import { supabase } from '../../supabase'
import { fetchAll, errMsg } from '../../utils'
import { readWorkbook, pick, pickNum, pickDate, norm } from '../../excel'
import ItShell from './ItShell'
import { guessKind, makeAssetCode } from './data'
import { officeMatcher, canonicalizer, isTestName, uniqueCodes, assetFinder, archivedAssets, ARCHIVE_STATUS } from './importRules'

// Tabs of the AppSheet Google Sheet "Arul_App_Hardware_Maintainance" (download it as .xlsx).
const SHEETS = {
  categories: ['Product_Category'], statuses: ['Status'], assets: ['Inventory_Details'], services: ['Service_Details'],
  refills: ['Refill_Details'], transfers: ['Diversion_Details'], changes: ['Status_Change'], reqs: ['Requirements'],
  kits: ['Adhar_Status'], network: ['Network_Status'], updates: ['Inventory_last_Updated'], tasks: ['Work_To_be_Done'],
  issues: ['Karur Division- Technical Issue', 'Technical Issue', 'Technical_Issue'],
}
const LABELS = {
  categories: 'Product_Category', statuses: 'Status', assets: 'Inventory_Details', services: 'Service_Details', refills: 'Refill_Details',
  transfers: 'Diversion_Details', changes: 'Status_Change', reqs: 'Requirements', kits: 'Adhar_Status', network: 'Network_Status',
  updates: 'Inventory_last_Updated', tasks: 'Work_To_be_Done', issues: 'Technical Issue (form)',
}
const findSheet = (book, names) => {
  const want = names.map(norm)
  const k = Object.keys(book).find((n) => want.includes(norm(n))) || Object.keys(book).find((n) => want.some((w) => norm(n).includes(w)))
  return k ? book[k] : []
}
const lastBy = (rows, keyFn) => [...new Map(rows.map((r) => [keyFn(r), r])).values()]

async function upsertAll(table, rows, onConflict, add) {
  for (let i = 0; i < rows.length; i += 400) {
    const { error } = await supabase.from(table).upsert(rows.slice(i, i + 400), { onConflict })
    if (error) throw new Error(`${table}: ${error.message}`)
  }
  if (add) add(rows.length)
}

function Inner({ divisionId, division }) {
  const [book, setBook] = useState(null)
  const [log, setLog] = useState([])
  const [busy, setBusy] = useState(false)
  const add = (s) => setLog((l) => [...l, s])

  const onFile = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setLog([])
    try {
      const b = await readWorkbook(file)
      setBook({ name: file.name, ...Object.fromEntries(Object.entries(SHEETS).map(([k, n]) => [k, findSheet(b, n)])) })
    } catch (err) { add(`❌ ${errMsg(err)}`) }
  }

  const run = async () => {
    if (!window.confirm(`Import "${book.name}" into ${division?.name}?\n\nRecords with the same ID are updated; nothing is deleted.`)) return
    setBusy(true); setLog([])
    const D = divisionId
    try {
      const offices = await fetchAll(() => supabase.from('offices').select('id, office_name').eq('division_id', D).order('id'))
      const { match: off, unmatched } = officeMatcher(offices)
      const cat = canonicalizer(book.categories.map((r) => pick(r, 'Category')))
      const st = canonicalizer(book.statuses.map((r) => pick(r, 'Working_Status', 'Status')))
      const testAssets = book.assets.filter((r) => isTestName(pick(r, 'Office_Name'))).length

      // 1. Assets
      const assets = uniqueCodes(book.assets.map((r) => {
        const base = {
          category: cat(pick(r, 'Category')), branch: pick(r, 'Branch'), make: pick(r, 'Make'), model: pick(r, 'MODEL', 'Model'), serial_no: pick(r, 'SERIAL_NUMBER', 'Serial_Number'),
          processor: pick(r, 'PROCESSOR'), ram: pick(r, 'RAM'), hard_disk: pick(r, 'HARD_DISK'), os: pick(r, 'OS'), mac_address: pick(r, 'MAC_ADDRESS'), ip_config: pick(r, 'IP_CONFIG'),
          status: st(pick(r, 'Status')), cost: pickNum(r, 'Cost_of_Purchase'), supply_date: pickDate(r, 'Date_of_Supply') || null, install_date: pickDate(r, 'Date_of_Installation') || null,
          warranty_period: pick(r, 'Period_of_Warranty'), amc: pick(r, 'AMC'), specification: pick(r, 'Specification'), repair_replacement: pick(r, 'Repair_Replacement'),
          remarks: pick(r, 'Remarks'), updated_by: pick(r, 'updated_by'),
        }
        return { division_id: D, asset_code: pick(r, 'ID') || makeAssetCode(base), _skip: isTestName(pick(r, 'Office_Name')), ...base, ...off(pick(r, 'Office_Name')) }
      }).filter((a) => a.asset_code && !a._skip).map(({ _skip, ...a }) => a))
      await upsertAll('it_assets', assets, 'division_id,asset_code', (n) => add(`✔ Assets: ${n}${testAssets ? ` (${testAssets} test row skipped)` : ''}`))

      // 2. Pick lists (from their tabs plus every value used on assets)
      const cats = new Set([...book.categories.map((r) => cat(pick(r, 'Category'))), ...assets.map((a) => a.category)].filter(Boolean))
      await upsertAll('it_categories', [...cats].map((name) => ({ division_id: D, name })), 'division_id,name', (n) => add(`✔ Categories: ${n}`))
      const sts = new Set([...book.statuses.map((r) => st(pick(r, 'Working_Status', 'Status'))), ...assets.map((a) => a.status)].filter(Boolean))
      const { data: oldSts } = await supabase.from('it_statuses').select('name').eq('division_id', D)
      const have = new Set((oldSts || []).map((s) => s.name))
      const newSts = [...sts].filter((n) => !have.has(n)).map((name) => ({ division_id: D, name, kind: guessKind(name) }))
      await upsertAll('it_statuses', newSts, 'division_id,name', () => add(`✔ Statuses: ${sts.size} (${newSts.length} new; check their Condition in Master setup › Status list)`))

      // 3. History, linked to assets by the old ID
      const loadAssets = () => fetchAll(() => supabase.from('it_assets').select('id, asset_code, serial_no').eq('division_id', D).order('id'))
      let findAsset = assetFinder(await loadAssets())
      const archived = archivedAssets([...book.services, ...book.refills], findAsset, pick, D)
      if (archived.length) {
        await upsertAll('it_statuses', [{ division_id: D, name: ARCHIVE_STATUS, kind: 'condemned' }], 'division_id,name')
        await upsertAll('it_assets', archived, 'division_id,asset_code', (n) => add(`✔ Archived assets (only in old service records): ${n}`))
        findAsset = assetFinder(await loadAssets())
      }
      const hist = async (label, rows, table, build) => {
        let skip = 0
        const out = lastBy(rows.map((r, i) => {
          const ref = findAsset(pick(r, 'ID'), pick(r, 'Serial_Number'))
          if (!ref) { skip++; return null }
          return { division_id: D, legacy_code: pick(r, 'Ref') || `ROW${i + 2}`, asset_ref: ref, ...build(r) }
        }).filter(Boolean), (x) => x.legacy_code)
        await upsertAll(table, out, 'division_id,legacy_code')
        add(`✔ ${label}: ${out.length}${skip ? ` (${skip} skipped: no asset with that ID or serial no)` : ''}`)
      }
      const d = (r) => pickDate(r, 'Date') || new Date().toISOString().slice(0, 10)
      await hist('Service entries', book.services, 'it_services', (r) => ({ service_date: d(r), description: pick(r, 'Description'), spare_cost: pickNum(r, 'Spare_Cost'), service_cost: pickNum(r, 'Service_Cost'), entered_by: pick(r, 'User_Details') }))
      await hist('Toner refills', book.refills, 'it_refills', (r) => ({ refill_date: d(r), description: pick(r, 'Description'), cost: pickNum(r, 'Cost_Toner_Refilling'), pages: Math.round(pickNum(r, 'No.of Pages Taken', 'Pages')), entered_by: pick(r, 'User_Details') }))
      await hist('Transfers', book.transfers, 'it_transfers', (r) => { const to = off(pick(r, 'Office_To')); return { transfer_date: d(r), from_office: pick(r, 'Office_From'), to_office_ref: to.office_ref, to_office: to.office_name, remarks: pick(r, 'Remarks'), entered_by: pick(r, 'updated_by') } })
      await hist('Status changes', book.changes, 'it_status_changes', (r) => ({ change_date: d(r), status_from: st(pick(r, 'Status_From')), status_to: st(pick(r, 'Status_To')), remarks: pick(r, 'Remarks'), entered_by: pick(r, 'updated_by') }))

      // 4. Office-level tabs
      const real = (rows) => rows.filter((r) => !isTestName(pick(r, 'Office_Name')))
      const reqs = lastBy(real(book.reqs).map((r, i) => ({ division_id: D, legacy_code: pick(r, 'ID') || `ROW${i + 2}`, ...off(pick(r, 'Office_Name')), requirement: pick(r, 'Requirement'), status: /complete/i.test(pick(r, 'Status')) ? 'Completed' : 'Pending' })), (x) => x.legacy_code)
      await upsertAll('it_requirements', reqs, 'division_id,legacy_code', (n) => add(`✔ Requirements: ${n}`))

      const ws = (v, dflt = 'Working') => (/not/i.test(v) ? 'Not_Working' : /spare/i.test(v) ? 'Spare' : /work/i.test(v) ? 'Working' : v || dflt)
      const kitRows = real(book.kits).map((r) => ({ ...r, _t: pick(r, 'Now') })).sort((a, b) => String(a._t).localeCompare(String(b._t)))
      const kits = lastBy(kitRows.map((r) => {
        const o = off(pick(r, 'Office_Name'))
        return { division_id: D, office_ref: o.office_ref, office_name: o.office_name, station: pick(r, 'Adhar_Station'), working_status: ws(pick(r, 'Working_Status')), camera: ws(pick(r, 'Camera_Status')), iris: ws(pick(r, 'Iris_Status')), printer: ws(pick(r, 'Printer_Status')), link_4g: ws(pick(r, '4G_Status')), remarks: pick(r, 'Remarks'), updated_by: pick(r, 'Useremail') }
      }).filter((k) => k.office_name), (k) => `${k.office_name}|${k.station}`)
      await upsertAll('it_aadhaar_kits', kits, 'division_id,office_name,station', (n) => add(`✔ Aadhaar kits: ${n} (latest entry per station)`))

      const nsp = (v, dflt) => (/not.?avail/i.test(v) ? 'Not_Available' : /not/i.test(v) ? 'Not_Working' : /work/i.test(v) ? 'Working' : v || dflt)
      const net = lastBy(real(book.network).map((r) => ({ division_id: D, ...off(pick(r, 'Office_Name')), facility_id: pick(r, 'Facility_ID'), weg_code: pick(r, 'Weg_Code'), network_condition: nsp(pick(r, 'Network_Condition'), 'Working'), nsp1_status: nsp(pick(r, 'NSP1_Status'), 'Working'), nsp2_status: nsp(pick(r, 'NSP2_Status'), 'Not_Available'), nsp2_type: pick(r, 'NSP2_Type'), nsp1_contact_person: pick(r, 'NSP1_Contact_Person'), nsp1_contact_no: pick(r, 'NSP1_Contact_No'), remarks: pick(r, 'Remarks') })).filter((n) => n.office_name), (n) => n.office_name)
      await upsertAll('it_network', net, 'division_id,office_name', (n) => add(`✔ Network status: ${n}`))

      const ups = lastBy(real(book.updates).map((r) => ({ division_id: D, ...off(pick(r, 'Office_Name')), last_updated: pickDate(r, 'Inventory_Last_Updated') })).filter((u) => u.office_name && u.last_updated), (u) => u.office_name)
      await upsertAll('it_office_updates', ups, 'division_id,office_name', (n) => add(`✔ Inventory last updated: ${n}`))

      const tasks = lastBy(real(book.tasks).map((r, i) => ({ division_id: D, legacy_code: pick(r, 'ID') || `ROW${i + 2}`, task_date: d(r), office_name: off(pick(r, 'Office_Name')).office_name, purpose: pick(r, 'Purpose'), status: /^completed/i.test(pick(r, 'Status')) ? 'Completed' : 'Not_Completed', remarks: pick(r, 'Remarks'), steps_done: pick(r, 'Step_Done'), completed_date: pickDate(r, 'Completed_Date') || null })), (x) => x.legacy_code)
      await upsertAll('it_tasks', tasks, 'division_id,legacy_code', (n) => add(`✔ Work to be done: ${n}`))

      const issues = lastBy(book.issues.map((r, i) => ({
        division_id: D, legacy_code: pick(r, 'Response ID') || `ROW${i + 2}`, reported_at: pickDate(r, 'Timestamp') || new Date().toISOString().slice(0, 10),
        office_name: pick(r, 'Office Name(HO/SO/BO)', 'Office Name'), account_office: pick(r, 'Corresponding SO/HO Name (In case of BO) Fill it'),
        description: pick(r, 'Issue Description ( if issue is related to article/MO send the detail report of article number/emo number with details)', 'Issue Description'),
        facility_id: pick(r, 'Facility id'), profit_centre: pick(r, 'Profit Centre'), mobile: pick(r, 'Mobile -Whatsapp number ( for further queries related to issue)', 'Mobile'), email: pick(r, 'Email Address'),
      })).filter((x) => x.office_name || x.description), (x) => x.legacy_code)
      await upsertAll('it_issues', issues, 'division_id,legacy_code', (n) => add(`✔ Technical issues: ${n} (new ones start as Open)`))

      if (unmatched.size) add(`⚠ ${unmatched.size} name(s) are not in Office Details, so they are kept as their own location: ${[...unmatched].join(', ')}`)
      add('🎉 Import finished.')
    } catch (err) { add(`❌ ${errMsg(err)}`) } finally { setBusy(false) }
  }

  return (
    <div className="card" style={{ maxWidth: 800 }}>
      <h3>Import from the AppSheet Google Sheet</h3>
      <ol className="small" style={{ paddingLeft: 18 }}>
        <li>Open the Google Sheet <b>Arul_App_Hardware_Maintainance</b>.</li>
        <li>File › Download › <b>Microsoft Excel (.xlsx)</b>.</li>
        <li>Choose that file below. Import Office Details first (Master setup › Offices) so offices link up.</li>
      </ol>
      <p className="muted small">You can import again later: records with the same ID are updated, never duplicated. Nothing is deleted. Technical issues you have already marked Resolved stay Resolved.</p>
      <label className="btn primary">Choose Excel file<input type="file" accept=".xlsx,.csv" hidden onChange={onFile} /></label>
      {book && (
        <div style={{ marginTop: 14 }}>
          <div className="table-wrap"><table><tbody>
            {Object.keys(SHEETS).map((k) => (
              <tr key={k}><td>{LABELS[k]}</td><td className="num">{book[k].length ? `${book[k].length} rows` : <span className="muted">not found</span>}</td></tr>
            ))}
          </tbody></table></div>
          <button className="btn primary" style={{ marginTop: 12 }} disabled={busy || !book.assets.length} onClick={run}>{busy ? 'Importing…' : `Import into ${division?.name}`}</button>
          {!book.assets.length && <p className="warn-text small">No Inventory_Details tab found in this file.</p>}
        </div>
      )}
      {log.length > 0 && <pre className="log">{log.join('\n')}</pre>}
    </div>
  )
}

export default function ItImport() {
  return <ItShell title="Import from AppSheet">{(divisionId, division) => <Inner divisionId={divisionId} division={division} />}</ItShell>
}
