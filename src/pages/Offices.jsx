import { useEffect, useMemo, useState, useCallback } from 'react'
import { supabase } from '../supabase'
import { useActiveDivision } from '../hooks'
import { useAuth } from '../auth'
import { fetchAll, errMsg } from '../utils'
import { readWorkbook, writeWorkbook } from '../excel'
import { OFFICE_COLUMNS, SAMPLE_ROW, OFFICE_TYPES, parseOfficeRows, importOffices, officeValues } from '../officeTemplate'
import DivisionPicker from '../components/DivisionPicker'
import Toast from '../components/Toast'

// Common Office Details master: used by Aadhaar, Stock Branch and future modules.
export default function Offices() {
  const ctx = useActiveDivision()
  const { divisionId, division } = ctx
  const { isSuper, isDivAdmin } = useAuth()
  const canEdit = isSuper || isDivAdmin
  const [offices, setOffices] = useState([])
  const [stations, setStations] = useState([])
  const [q, setQ] = useState('')
  const [sub, setSub] = useState('')
  const [type, setType] = useState('')
  const [preview, setPreview] = useState(null)
  const [editing, setEditing] = useState(null)
  const [busy, setBusy] = useState(false)
  const [toast, setToast] = useState(null)
  const fail = (e) => setToast({ type: 'err', text: errMsg(e) })

  const load = useCallback(async () => {
    if (!divisionId) { setOffices([]); setStations([]); return }
    try {
      const [o, s] = await Promise.all([
        fetchAll(() => supabase.from('offices').select('*').eq('division_id', divisionId).order('sub_division').order('office_name')),
        fetchAll(() => supabase.from('aadhar_stations').select('id, office_ref, station_id, active').eq('division_id', divisionId).order('station_id')),
      ])
      setOffices(o); setStations(s)
    } catch (e) { fail(e) }
  }, [divisionId])
  useEffect(() => { load() }, [load])

  const stationsOf = useMemo(() => {
    const m = {}
    for (const s of stations) (m[s.office_ref] ||= []).push(s)
    return m
  }, [stations])
  const subs = useMemo(() => [...new Set(offices.map((o) => o.sub_division))].filter(Boolean).sort(), [offices])
  const types = useMemo(() => [...new Set(offices.map((o) => o.office_type))].filter(Boolean).sort(), [offices])
  const shown = offices.filter((o) => (!sub || o.sub_division === sub) && (!type || o.office_type === type) &&
    (!q || `${o.office_name} ${o.office_id} ${o.sub_office_name} ${o.office_pincode}`.toLowerCase().includes(q.toLowerCase())))

  const onFile = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      const book = await readWorkbook(file)
      // Prefer a sheet called Office_Details; otherwise the first sheet.
      const name = Object.keys(book).find((n) => /office.?det/i.test(n)) || Object.keys(book)[0]
      const { offices: rows, skipped } = parseOfficeRows(book[name] || [])
      if (!rows.length) return fail('No offices found. The sheet needs at least Office_Apt_ID and Office_Name columns.')
      setPreview({ rows, skipped, sheet: name, file: file.name })
    } catch (err) { fail(err) }
  }

  const doImport = async () => {
    setBusy(true)
    try {
      const n = await importOffices(supabase, divisionId, preview.rows)
      setToast({ text: `${n} offices saved to ${division?.name}` })
      setPreview(null)
      load()
    } catch (e) { fail(e) } finally { setBusy(false) }
  }

  const exportRows = (list) => [
    OFFICE_COLUMNS.map((c) => c.header),
    ...list.map((o) => OFFICE_COLUMNS.map((c) =>
      c.key === 'division_name' ? division?.name || ''
        : c.key === 'aadhar_stations' ? (stationsOf[o.id] || []).map((s) => s.station_id).join(', ')
          : o[c.key] ?? '')),
  ]

  const downloadTemplate = () => writeWorkbook('Office_Details_Template.xlsx', [
    { sheet: 'Office_Details', rows: [OFFICE_COLUMNS.map((c) => c.header), OFFICE_COLUMNS.map((c) => SAMPLE_ROW[c.key])] },
    { sheet: 'How_to_fill', rows: [['Column', 'Required', 'Notes'], ...OFFICE_COLUMNS.map((c) => [c.header, c.required ? 'Yes' : '', NOTES[c.key] || ''])] },
  ]).catch(fail)

  const remove = async (o) => {
    if (!window.confirm(`Delete ${o.office_name} (${o.office_id})?\n\nIts Aadhaar stations and entries are deleted too. Offices with stock issues cannot be deleted — untick "Active" instead.`)) return
    const { error } = await supabase.from('offices').delete().eq('id', o.id)
    if (error) return fail(/foreign key|violates/.test(error.message) ? 'This office has stock records. Mark it inactive instead.' : error)
    load()
  }

  return (
    <>
      <h2>Office Details</h2>
      <p className="muted small" style={{ marginTop: -6 }}>One common office list for every module (Aadhaar, Stock Branch…). Each division uploads its own offices.</p>
      <div className="card row wrap gap" style={{ alignItems: 'flex-end' }}>
        <DivisionPicker ctx={ctx} />
        {divisionId && (
          <>
            {canEdit && <label className="btn primary">Upload Excel / CSV<input type="file" accept=".xlsx,.csv" hidden onChange={onFile} /></label>}
            {canEdit && <button className="btn c-teal" onClick={downloadTemplate}>Download template</button>}
            {canEdit && <button className="btn" onClick={() => setEditing({ ...Object.fromEntries(OFFICE_COLUMNS.map((c) => [c.key, ''])), active: true, stationText: '' })}>Add office</button>}
            {!canEdit && <span className="pill ok" style={{ alignSelf: 'center' }}>View only</span>}
            <button className="btn c-green" onClick={() => writeWorkbook(`Office_Details_${division?.slug}.xlsx`, [{ sheet: 'Office_Details', rows: exportRows(offices) }]).catch(fail)}>Export</button>
          </>
        )}
      </div>

      {preview && (
        <div className="card">
          <h3>Ready to save {preview.rows.length} offices into {division?.name}</h3>
          <p className="muted small">From “{preview.file}”, sheet “{preview.sheet}”. Existing offices with the same Office_Apt_ID are updated, new ones are added.
            {preview.skipped > 0 && ` ${preview.skipped} rows skipped (empty or repeated).`}
            {' '}{preview.rows.filter((r) => r.stations.length).length} offices have Aadhaar stations.</p>
          <div className="table-wrap" style={{ maxHeight: 260 }}>
            <table><thead><tr><th>Office_Apt_ID</th><th>Office</th><th>Type</th><th>Sub Office</th><th>Sub Division</th><th>Aadhaar Station</th></tr></thead>
              <tbody>{preview.rows.slice(0, 100).map((r) => <tr key={r.office_id}><td>{r.office_id}</td><td>{r.office_name}</td><td>{r.office_type}</td><td>{r.sub_office_name}</td><td>{r.sub_division}</td><td>{r.stations.join(', ')}</td></tr>)}</tbody>
            </table>
          </div>
          <div className="row gap" style={{ marginTop: 10 }}>
            <button className="btn primary" onClick={doImport} disabled={busy}>{busy ? 'Saving…' : 'Save offices'}</button>
            <button className="btn" onClick={() => setPreview(null)}>Cancel</button>
          </div>
        </div>
      )}

      {editing && <OfficeForm office={editing} subs={subs} onCancel={() => setEditing(null)} divisionId={divisionId}
        onSaved={() => { setEditing(null); load(); setToast({ text: 'Saved' }) }} onErr={fail} />}

      {divisionId && (
        <div className="card">
          <div className="row wrap gap">
            <select value={sub} onChange={(e) => setSub(e.target.value)}>
              <option value="">All sub divisions</option>
              {subs.map((s) => <option key={s}>{s}</option>)}
            </select>
            <select value={type} onChange={(e) => setType(e.target.value)}>
              <option value="">All types</option>
              {types.map((s) => <option key={s}>{s}</option>)}
            </select>
            <input className="grow" placeholder="Search office / ID / S.O / pincode" value={q} onChange={(e) => setQ(e.target.value)} />
            <span className="muted small" style={{ alignSelf: 'center' }}>{shown.length} of {offices.length}</span>
          </div>
          <div className="table-wrap" style={{ marginTop: 10, maxHeight: '65vh' }}>
            <table>
              <thead><tr><th>Office</th><th>Apt ID</th><th>Type</th><th>Sub Office</th><th>Sub Division</th><th>Head Office</th><th>Pincode</th><th>In-charge</th><th>Mobile</th><th>Aadhaar Station</th><th></th></tr></thead>
              <tbody>
                {shown.map((o) => (
                  <tr key={o.id} className={o.active ? '' : 'dim'}>
                    <td><b>{o.office_name}</b>{!o.active && ' (inactive)'}<div className="muted small">{o.office_address}</div></td>
                    <td>{o.office_id}</td><td>{o.office_type}</td><td>{o.sub_office_name}</td><td>{o.sub_division}</td>
                    <td>{o.head_office_name}</td><td>{o.office_pincode}</td>
                    <td>{o.office_incharge_designation}{o.office_incharge_name ? ` – ${o.office_incharge_name}` : ''}</td>
                    <td>{o.office_incharge_mobile && <a href={`tel:${o.office_incharge_mobile}`}>{o.office_incharge_mobile}</a>}</td>
                    <td>{(stationsOf[o.id] || []).map((s) => s.station_id).join(', ')}</td>
                    <td className="right nowrap">{canEdit && <>
                      <button className="btn sm" onClick={() => setEditing({ ...o, stationText: (stationsOf[o.id] || []).map((s) => s.station_id).join(', ') })}>Edit</button>{' '}
                      <button className="btn sm danger" onClick={() => remove(o)}>Delete</button>
                    </>}</td>
                  </tr>
                ))}
                {!shown.length && <tr><td colSpan={11} className="muted center-text">No offices. Download the template, fill it and upload.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}
      <Toast msg={toast} onClose={() => setToast(null)} />
    </>
  )
}

const NOTES = {
  office_id: 'Unique office ID (Office_Apt_ID / facility ID). Used to update an office on re-upload.',
  office_type: 'HPO / SPO / BPO / SDO / PDN',
  sub_office_name: 'Account S.O of the office (for a B.O, its S.O)',
  division_name: 'For reference only; offices go into the division you select before uploading',
  latitude: 'Decimal degrees, e.g. 11.234567 (blank if not known). Used by the Map menu',
  longitude: 'Decimal degrees, e.g. 78.881234 (blank if not known)',
  aadhar_stations: 'Only for offices with an Aadhaar centre. Two stations: write both separated by comma, e.g. ST001, ST002',
}

function OfficeForm({ office, subs, divisionId, onSaved, onCancel, onErr }) {
  const [o, setO] = useState(office)
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => setO({ ...o, [k]: k === 'active' ? e.target.checked : e.target.value })
  const fields = OFFICE_COLUMNS.filter((c) => !c.virtual)

  const save = async (e) => {
    e.preventDefault()
    const row = officeValues(o)
    if (!row.office_id || !row.office_name) return onErr('Office_Apt_ID and Office_Name are required')
    setBusy(true)
    try {
      const { data, error } = o.id
        ? await supabase.from('offices').update({ ...row, active: o.active }).eq('id', o.id).select('id').single()
        : await supabase.from('offices').insert({ ...row, active: o.active, division_id: divisionId }).select('id').single()
      if (error) throw (/duplicate/.test(error.message) ? new Error('An office with this Office_Apt_ID already exists') : error)
      // Sync Aadhaar stations with the text box.
      const wanted = [...new Set(String(o.stationText || '').split(/[,;/]/).map((s) => s.trim()).filter(Boolean))]
      const { data: cur } = await supabase.from('aadhar_stations').select('id, station_id').eq('office_ref', data.id)
      const removeIds = (cur || []).filter((s) => !wanted.includes(s.station_id)).map((s) => s.id)
      if (removeIds.length) {
        if (!window.confirm(`Remove Aadhaar station(s) ${(cur || []).filter((s) => removeIds.includes(s.id)).map((s) => s.station_id).join(', ')}? Their Aadhaar entries will be deleted.`)) { setBusy(false); return }
        const { error: dErr } = await supabase.from('aadhar_stations').delete().in('id', removeIds)
        if (dErr) throw dErr
      }
      const add = wanted.filter((w) => !(cur || []).some((s) => s.station_id === w))
      if (add.length) {
        const { error: aErr } = await supabase.from('aadhar_stations').insert(add.map((s) => ({ division_id: divisionId, office_ref: data.id, station_id: s })))
        if (aErr) throw aErr
      }
      onSaved()
    } catch (err) { onErr(err) } finally { setBusy(false) }
  }

  return (
    <form className="card" onSubmit={save}>
      <h3>{o.id ? `Edit ${o.office_name}` : 'Add office'}</h3>
      <div className="grid4">
        {fields.map((c) => (
          <div className="field" key={c.key}>
            <label>{c.header.replace(/_/g, ' ')}{c.required ? ' *' : ''}</label>
            {c.key === 'office_type'
              ? <select value={o[c.key]} onChange={set(c.key)}><option value="">—</option>{OFFICE_TYPES.map((t) => <option key={t}>{t}</option>)}</select>
              : <input value={o[c.key] ?? ''} onChange={set(c.key)} list={c.key === 'sub_division' ? 'subs' : undefined} required={c.required} />}
          </div>
        ))}
        <div className="field">
          <label>Aadhaar Station ID(s)</label>
          <input value={o.stationText} onChange={set('stationText')} placeholder="Blank if no Aadhaar centre" />
        </div>
      </div>
      <datalist id="subs">{subs.map((s) => <option key={s} value={s} />)}</datalist>
      <label className="check"><input type="checkbox" checked={o.active} onChange={set('active')} /> Active</label>
      <div className="row gap" style={{ marginTop: 10 }}>
        <button className="btn primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
        <button type="button" className="btn" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  )
}
