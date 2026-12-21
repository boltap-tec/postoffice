import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../supabase'
import { useActiveDivision } from '../hooks'
import { useCanEdit } from '../auth'
import { fetchAll, todayIST, fmtDate, downloadCSV, copyText, errMsg } from '../utils'
import DivisionPicker from '../components/DivisionPicker'
import Toast from '../components/Toast'
import Icon from '../components/Icon'
import ImageButton from '../components/ImageButton'
import { AadharHero } from '../components/AadharPerf'
import { UPLOAD_FIELDS, uploadRows, applyOrder, moveItem } from '../aadhar'

// Order kept on this device when supabase/aadhar-upload-order.sql has not been run.
const localKey = (divisionId) => `po.aadharUploadOrder.${divisionId}`
const readLocal = (divisionId) => {
  try { return JSON.parse(localStorage.getItem(localKey(divisionId))) || [] } catch { return [] }
}
const noTable = (e) => e?.code === 'PGRST205' || e?.code === '42P01'

async function loadOrder(divisionId) {
  const { data, error } = await supabase.from('aadhar_upload_order').select('office_ids').eq('division_id', divisionId).maybeSingle()
  if (error && !noTable(error)) throw error
  return data ? data.office_ids : readLocal(divisionId)
}

// Returns false when the order could only be kept on this device.
async function saveOrder(divisionId, ids) {
  const { error } = await supabase.from('aadhar_upload_order').upsert({ division_id: divisionId, office_ids: ids, updated_at: new Date().toISOString() })
  if (error && !noTable(error)) throw error
  if (error) localStorage.setItem(localKey(divisionId), JSON.stringify(ids))
  else localStorage.removeItem(localKey(divisionId))
  return !error
}

export default function AadharUpload() {
  const ctx = useActiveDivision()
  const { divisionId, division } = ctx
  const canEdit = useCanEdit()
  const [date, setDate] = useState(todayIST())
  const [data, setData] = useState(null) // { stations, entries } of the chosen date
  const [order, setOrder] = useState([])
  const [draft, setDraft] = useState(null) // rows while the order is being changed
  const [busy, setBusy] = useState(false)
  const [toast, setToast] = useState(null)
  const dragFrom = useRef(null)
  const request = useRef(0)

  // Only the latest request may fill the table, so figures never belong to another date.
  const load = useCallback(async () => {
    const id = ++request.current
    setData(null); setDraft(null)
    if (!divisionId || !date) return
    try {
      const [stations, entries, ids] = await Promise.all([
        fetchAll(() => supabase.from('aadhar_station_list').select('id, office_ref, sub_division, office_id, office_name, station_id, active')
          .eq('division_id', divisionId).order('sub_division').order('office_name').order('station_id').order('id')),
        fetchAll(() => supabase.from('aadhar_entries').select('id, station_ref, new_count, mbu_count, mbu_paid_count, total')
          .eq('division_id', divisionId).eq('entry_date', date).order('id')),
        loadOrder(divisionId),
      ])
      if (id !== request.current) return
      setOrder(ids); setData({ stations, entries })
    } catch (e) {
      if (id === request.current) setToast({ type: 'err', text: errMsg(e) })
    }
  }, [divisionId, date])
  useEffect(() => { load() }, [load])

  const saved = useMemo(() => (data ? applyOrder(uploadRows(data.stations, data.entries), order) : []), [data, order])
  const rows = draft || saved
  const sum = (k) => rows.reduce((a, r) => a + r[k], 0)
  const pending = rows.filter((r) => r.updated < r.kits)

  const move = (from, to) => setDraft((d) => moveItem(d, from, to))
  const store = async (ids, text) => {
    setBusy(true)
    try {
      const shared = await saveOrder(divisionId, ids)
      setOrder(ids); setDraft(null)
      setToast({ text: shared ? text : `${text} (on this device only)` })
    } catch (e) { setToast({ type: 'err', text: errMsg(e) }) }
    setBusy(false)
  }
  const saveDraft = () => {
    const ids = draft.map((r) => r.id)
    // Offices not shown on this date keep their place after the rest.
    store([...ids, ...order.filter((id) => !ids.includes(id))], 'Office order saved')
  }
  const resetOrder = () => {
    if (window.confirm('Go back to the default order (sub division, then office name)?')) store([], 'Default order restored')
  }

  const status = (r) => (r.updated === r.kits ? 'Updated' : r.updated ? `${r.updated} of ${r.kits} kits updated` : 'Not updated')
  const copy = async (lines, text) => { if (await copyText(lines.map((l) => l.join('\t')).join('\n'))) setToast({ text }) }
  const copyTable = () => copy([
    ['#', 'Sub Division', 'Office', 'Station ID', ...UPLOAD_FIELDS.map((f) => f.label)],
    ...rows.map((r, i) => [i + 1, r.sub_division, r.office_name, r.stations.join(', '), ...UPLOAD_FIELDS.map((f) => r[f.key])]),
  ], 'Table copied')
  const copyCounts = () => copy(rows.map((r) => UPLOAD_FIELDS.map((f) => r[f.key])), 'Counts copied')
  const image = () => ({
    title: 'Aadhaar Daily Upload', division: division.name, sub: fmtDate(date),
    blocks: [{
      title: 'Office wise counts', cols: ['#', 'Office', 'Station ID', ...UPLOAD_FIELDS.map((f) => `#${f.label}`), 'Status'],
      rows: rows.map((r, i) => [i + 1, { t: r.office_name, sub: r.sub_division }, r.stations.join(', '), ...UPLOAD_FIELDS.map((f) => r[f.key]), { t: status(r), tone: r.updated === r.kits ? 'ok' : r.updated ? 'warn' : 'bad' }]),
      total: ['', 'Total', '', ...UPLOAD_FIELDS.map((f) => sum(f.key)), ''],
    }],
    foot: pending.length ? `${pending.length} of ${rows.length} offices have not fully updated; their missing figures count as 0.` : '',
  })
  const exportCsv = () => downloadCSV(`aadhar_upload_${division?.slug}_${date}.csv`, rows.map((r, i) => ({
    '#': i + 1, 'Sub Division': r.sub_division, Office: r.office_name, 'Station ID': r.stations.join(', '),
    ...Object.fromEntries(UPLOAD_FIELDS.map((f) => [f.label, r[f.key]])), Status: status(r),
  })))

  return (
    <>
      <AadharHero title="Aadhaar Daily Upload" sub="Office wise New, MBU and Other counts to enter in the other website" chips={[division?.name, fmtDate(date)]} />
      <div className="card row wrap gap filter-card" style={{ alignItems: 'flex-end' }}>
        <DivisionPicker ctx={ctx} />
        <div className="field" style={{ margin: 0 }}>
          <label htmlFor="upload-date">Date</label>
          <input id="upload-date" type="date" value={date} max={todayIST()} disabled={!!draft} onChange={(e) => setDate(e.target.value)} />
        </div>
        <button className="btn" disabled={!!draft} onClick={() => setDate(todayIST())}>Today</button>
        <button className="btn" disabled={!!draft} onClick={() => setDate(todayIST(-1))}>Yesterday</button>
        <button className="btn" disabled={!!draft} onClick={load}>Refresh</button>
      </div>

      {!divisionId ? <p className="muted">Select a division.</p> : !date ? <p className="muted">Pick a date.</p> : !data ? <p className="muted">Loading…</p> : (
        <div className="card">
          <div className="row between wrap gap">
            <h3 style={{ margin: 0 }}><span className="h3-icon"><Icon name="upload" size={16} /></span>{draft ? 'Change office order' : `Daily upload — ${fmtDate(date)}`}</h3>
            <div className="row wrap gap">
              {draft ? (
                <>
                  <button className="btn sm" onClick={() => setDraft(null)} disabled={busy}>Cancel</button>
                  {order.length > 0 && <button className="btn sm" onClick={resetOrder} disabled={busy}>Default order</button>}
                  <button className="btn sm primary" onClick={saveDraft} disabled={busy}>{busy ? 'Saving…' : 'Save order'}</button>
                </>
              ) : (
                <>
                  {canEdit && <button className="btn sm" onClick={() => setDraft(saved)} disabled={rows.length < 2}><Icon name="swap" size={14} />Change order</button>}
                  <button className="btn sm" onClick={copyTable} disabled={!rows.length}>Copy table</button>
                  <button className="btn sm" onClick={copyCounts} disabled={!rows.length}>Copy counts only</button>
                  <ImageButton build={image} file={`aadhar_upload_${division?.slug}_${date}`} disabled={!rows.length} />
                  <button className="btn sm c-green" onClick={exportCsv} disabled={!rows.length}>Export CSV</button>
                </>
              )}
            </div>
          </div>
          {draft
            ? <p className="muted small">Type a new number and press Enter to move an office to that place, use the arrows, or drag the handle.</p>
            : pending.length > 0 && <div className="error warn">{pending.length} of {rows.length} offices have not fully updated for {fmtDate(date)}. Their missing figures count as 0 here.</div>}
          <div className="table-wrap" style={{ marginTop: 10 }}>
            <table className="upload-table">
              <thead><tr>
                <th>#</th><th>Sub Division</th><th>Office</th><th>Station ID</th>
                {UPLOAD_FIELDS.map((f) => <th key={f.key} className="num">{f.label}</th>)}<th>Status</th>
              </tr></thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={r.id}
                    onDragOver={draft ? (e) => e.preventDefault() : undefined}
                    onDrop={draft ? (e) => { e.preventDefault(); if (dragFrom.current != null) move(dragFrom.current, i); dragFrom.current = null } : undefined}>
                    <td className="nowrap">
                      {draft ? (
                        <span className="row order-cell">
                          <span className="drag" draggable title="Drag to move" aria-hidden="true"
                            onDragStart={(e) => { dragFrom.current = i; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', r.office_name) }}
                            onDragEnd={() => { dragFrom.current = null }}>⠿</span>
                          <PositionInput index={i} count={rows.length} label={r.office_name} onMove={(to) => move(i, to)} />
                          <button className="btn sm" disabled={i === 0} onClick={() => move(i, i - 1)} aria-label={`Move ${r.office_name} up`}>↑</button>
                          <button className="btn sm" disabled={i === rows.length - 1} onClick={() => move(i, i + 1)} aria-label={`Move ${r.office_name} down`}>↓</button>
                        </span>
                      ) : i + 1}
                    </td>
                    <td>{r.sub_division}</td>
                    <td><b>{r.office_name}</b></td>
                    <td>{r.stations.join(', ')}{r.kits > 1 && <span className="pill warn" style={{ marginLeft: 6 }}>{r.kits} kits</span>}</td>
                    {UPLOAD_FIELDS.map((f) => <td key={f.key} className="num count">{r[f.key]}</td>)}
                    <td><span className={`pill ${r.updated === r.kits ? 'ok' : r.updated ? 'warn' : 'bad'}`}>{status(r)}</span></td>
                  </tr>
                ))}
                {!rows.length && <tr><td colSpan={8} className="muted center-text">No offices with an Aadhaar station.</td></tr>}
              </tbody>
              {rows.length > 0 && (
                <tfoot><tr className="total-row">
                  <td colSpan={4}>Total</td>
                  {UPLOAD_FIELDS.map((f) => <td key={f.key} className="num count">{sum(f.key)}</td>)}
                  <td />
                </tr></tfoot>
              )}
            </table>
          </div>
          <p className="muted small">MBU = mandatory biometric, with and without amount. Other = biometric update + demographic update. Offices with more than one kit show the sum of all their kits.</p>
        </div>
      )}
      <Toast msg={toast} onClose={() => setToast(null)} />
    </>
  )
}

// Row number that can be typed over; moves the row on Enter or on leaving the box.
function PositionInput({ index, count, label, onMove }) {
  const [v, setV] = useState(String(index + 1))
  useEffect(() => { setV(String(index + 1)) }, [index])
  const commit = () => {
    const to = Math.min(Number(v), count) - 1
    if (!v || to < 0 || to === index) return setV(String(index + 1))
    onMove(to)
  }
  return (
    <input className="pos" inputMode="numeric" value={v} aria-label={`Position of ${label}`} onFocus={(e) => e.target.select()}
      onChange={(e) => setV(e.target.value.replace(/\D/g, '').slice(0, 4))} onBlur={commit}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} />
  )
}
