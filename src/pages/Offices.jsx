import { useEffect, useMemo, useState, useCallback } from 'react'
import Papa from 'papaparse'
import { supabase } from '../supabase'
import { useActiveDivision } from '../hooks'
import { fetchAll, downloadCSV, errMsg } from '../utils'
import DivisionPicker from '../components/DivisionPicker'
import Toast from '../components/Toast'

const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '')
const pick = (row, ...keys) => {
  for (const k of Object.keys(row)) if (keys.includes(norm(k))) return String(row[k] ?? '').trim()
  return ''
}

export default function Offices() {
  const ctx = useActiveDivision()
  const { divisionId, division } = ctx
  const [offices, setOffices] = useState([])
  const [q, setQ] = useState('')
  const [sub, setSub] = useState('')
  const [preview, setPreview] = useState(null)
  const [editing, setEditing] = useState(null)
  const [toast, setToast] = useState(null)
  const fail = (e) => setToast({ type: 'err', text: errMsg(e) })

  const load = useCallback(async () => {
    if (!divisionId) { setOffices([]); return }
    try {
      setOffices(await fetchAll(() => supabase.from('offices').select('*').eq('division_id', divisionId)
        .order('sub_division').order('office_name').order('station_id')))
    } catch (e) { fail(e) }
  }, [divisionId])
  useEffect(() => { load() }, [load])

  const subs = useMemo(() => [...new Set(offices.map((o) => o.sub_division))].filter(Boolean).sort(), [offices])
  const shown = offices.filter((o) => (!sub || o.sub_division === sub) &&
    (!q || `${o.office_name} ${o.office_id} ${o.station_id}`.toLowerCase().includes(q.toLowerCase())))

  const onFile = (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    Papa.parse(file, {
      header: true, skipEmptyLines: true,
      complete: ({ data }) => {
        const rows = data.map((r) => ({
          division: pick(r, 'division', 'divisionname'),
          sub_division: pick(r, 'subdivision', 'subdivisionname', 'subdiv'),
          office_id: pick(r, 'officeid', 'officecode', 'facilityid'),
          office_name: pick(r, 'officename', 'office', 'name'),
          station_id: pick(r, 'stationid', 'station'),
        })).filter((r) => r.office_id && r.office_name)
        const seen = new Set()
        const unique = rows.filter((r) => { const k = `${r.office_id}|${r.station_id}`; if (seen.has(k)) return false; seen.add(k); return true })
        const otherDiv = division ? unique.filter((r) => r.division && norm(r.division) !== norm(division.name) && !norm(division.name).includes(norm(r.division))).length : 0
        setPreview({ rows: unique, skipped: data.length - unique.length, otherDiv })
      },
      error: (err) => fail(err),
    })
  }

  const importRows = async () => {
    try {
      const payload = preview.rows.map(({ division: _d, ...r }) => ({ ...r, division_id: divisionId, active: true }))
      for (let i = 0; i < payload.length; i += 500) {
        const { error } = await supabase.from('offices').upsert(payload.slice(i, i + 500), { onConflict: 'division_id,office_id,station_id' })
        if (error) throw error
      }
      setToast({ text: `${payload.length} offices imported` })
      setPreview(null)
      load()
    } catch (e) { fail(e) }
  }

  const save = async (o) => {
    const row = { sub_division: o.sub_division.trim(), office_id: o.office_id.trim(), office_name: o.office_name.trim(), station_id: (o.station_id || '').trim(), active: o.active }
    if (!row.office_id || !row.office_name) return fail('Office ID and Office name are required')
    const { error } = o.id
      ? await supabase.from('offices').update(row).eq('id', o.id)
      : await supabase.from('offices').insert({ ...row, division_id: divisionId })
    if (error) return fail(/duplicate/.test(error.message) ? 'This Office ID + Station ID already exists' : error)
    setEditing(null); load(); setToast({ text: 'Saved' })
  }

  const remove = async (o) => {
    if (!window.confirm(`Delete ${o.office_name} (${o.office_id})?\nAll its Aadhaar entries will also be deleted. To keep history, untick "Active" instead.`)) return
    const { error } = await supabase.from('offices').delete().eq('id', o.id)
    if (error) return fail(error)
    load()
  }

  const template = () => downloadCSV('offices_template.csv', [
    { Division: division?.name || 'Namakkal', 'Sub Division': 'Namakkal East', Office_id: '12345678', office_name: 'Example SO', Station_ID: 'ST001' },
  ])

  return (
    <>
      <h2>Offices</h2>
      <div className="card row wrap gap" style={{ alignItems: 'flex-end' }}>
        <DivisionPicker ctx={ctx} />
        {divisionId && (
          <>
            <label className="btn primary">Upload CSV<input type="file" accept=".csv,text/csv" hidden onChange={onFile} /></label>
            <button className="btn" onClick={template}>Download template</button>
            <button className="btn" onClick={() => setEditing({ sub_division: '', office_id: '', office_name: '', station_id: '', active: true })}>Add office</button>
            <button className="btn" onClick={() => downloadCSV(`offices_${division?.slug}.csv`, offices.map((o) => ({ Division: division?.name, 'Sub Division': o.sub_division, Office_id: o.office_id, office_name: o.office_name, Station_ID: o.station_id, Active: o.active ? 'Yes' : 'No' })))}>Export</button>
          </>
        )}
      </div>
      {divisionId && (
        <p className="muted small">CSV columns: <b>Division, Sub Division, Office_id, office_name, Station_ID</b>. In Google Sheets use File → Download → CSV. Re-uploading updates existing offices (matched by Office_id + Station_ID).</p>
      )}

      {preview && (
        <div className="card">
          <h3>Ready to import {preview.rows.length} offices into {division?.name}</h3>
          {preview.skipped > 0 && <p className="muted small">{preview.skipped} rows skipped (empty or duplicate).</p>}
          {preview.otherDiv > 0 && <p className="warn-text small">{preview.otherDiv} rows have a different Division name in the file — check you picked the right division.</p>}
          <div className="table-wrap" style={{ maxHeight: 240 }}>
            <table><thead><tr><th>Sub Division</th><th>Office ID</th><th>Office</th><th>Station ID</th></tr></thead>
              <tbody>{preview.rows.slice(0, 50).map((r, i) => <tr key={i}><td>{r.sub_division}</td><td>{r.office_id}</td><td>{r.office_name}</td><td>{r.station_id}</td></tr>)}</tbody>
            </table>
          </div>
          <div className="row gap" style={{ marginTop: 10 }}>
            <button className="btn primary" onClick={importRows}>Import</button>
            <button className="btn" onClick={() => setPreview(null)}>Cancel</button>
          </div>
        </div>
      )}

      {editing && <OfficeForm office={editing} subs={subs} onSave={save} onCancel={() => setEditing(null)} />}

      {divisionId && (
        <div className="card">
          <div className="row wrap gap">
            <select value={sub} onChange={(e) => setSub(e.target.value)}>
              <option value="">All sub divisions</option>
              {subs.map((s) => <option key={s}>{s}</option>)}
            </select>
            <input className="grow" placeholder="Search office / ID / station" value={q} onChange={(e) => setQ(e.target.value)} />
            <span className="muted small" style={{ alignSelf: 'center' }}>{shown.length} of {offices.length}</span>
          </div>
          <div className="table-wrap" style={{ marginTop: 10 }}>
            <table>
              <thead><tr><th>Sub Division</th><th>Office ID</th><th>Office name</th><th>Station ID</th><th>Active</th><th></th></tr></thead>
              <tbody>
                {shown.map((o) => (
                  <tr key={o.id} className={o.active ? '' : 'dim'}>
                    <td>{o.sub_division}</td><td>{o.office_id}</td><td>{o.office_name}</td><td>{o.station_id}</td>
                    <td>{o.active ? 'Yes' : 'No'}</td>
                    <td className="right nowrap">
                      <button className="btn sm" onClick={() => setEditing(o)}>Edit</button>{' '}
                      <button className="btn sm danger" onClick={() => remove(o)}>Delete</button>
                    </td>
                  </tr>
                ))}
                {!shown.length && <tr><td colSpan={6} className="muted center-text">No offices. Upload a CSV or add one.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}
      <Toast msg={toast} onClose={() => setToast(null)} />
    </>
  )
}

function OfficeForm({ office, subs, onSave, onCancel }) {
  const [o, setO] = useState(office)
  const set = (k) => (e) => setO({ ...o, [k]: k === 'active' ? e.target.checked : e.target.value })
  return (
    <form className="card" onSubmit={(e) => { e.preventDefault(); onSave(o) }}>
      <h3>{o.id ? 'Edit office' : 'Add office'}</h3>
      <div className="grid4">
        <div className="field"><label>Sub Division</label><input list="subs" value={o.sub_division} onChange={set('sub_division')} /></div>
        <div className="field"><label>Office ID</label><input value={o.office_id} onChange={set('office_id')} required /></div>
        <div className="field"><label>Office name</label><input value={o.office_name} onChange={set('office_name')} required /></div>
        <div className="field"><label>Station ID</label><input value={o.station_id} onChange={set('station_id')} /></div>
      </div>
      <datalist id="subs">{subs.map((s) => <option key={s} value={s} />)}</datalist>
      <label className="check"><input type="checkbox" checked={o.active} onChange={set('active')} /> Active (shown in the office link and dashboard)</label>
      <div className="row gap" style={{ marginTop: 10 }}>
        <button className="btn primary">Save</button>
        <button type="button" className="btn" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  )
}
