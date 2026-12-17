import { useEffect, useMemo, useState, useCallback } from 'react'
import { supabase } from '../supabase'
import { useActiveDivision } from '../hooks'
import { fetchAll, todayIST, fmtDate, fmtTime, copyText, downloadCSV, errMsg, divisionLink } from '../utils'
import DivisionPicker from '../components/DivisionPicker'
import Toast from '../components/Toast'
import { COUNT_FIELDS, AMOUNT_FIELDS, calcAmounts, countTotal, rupees, sumEntries, entryColumns } from '../aadhar'

export default function AadharDashboard() {
  const ctx = useActiveDivision()
  const { divisionId, setDivisionId, canPick } = ctx
  const [date, setDate] = useState(todayIST())
  const [toast, setToast] = useState(null)

  return (
    <>
      <h2>Aadhaar Dashboard</h2>
      <div className="card row wrap gap" style={{ alignItems: 'flex-end' }}>
        <DivisionPicker ctx={ctx} allowAll />
        <div className="field" style={{ margin: 0 }}>
          <label>Date</label>
          <input type="date" value={date} max={todayIST()} onChange={(e) => setDate(e.target.value || todayIST())} />
        </div>
        <div className="row gap">
          <button className="btn sm" onClick={() => setDate(todayIST(-1))}>Yesterday</button>
          <button className="btn sm" onClick={() => setDate(todayIST())}>Today</button>
        </div>
      </div>
      {canPick && !divisionId
        ? <Overview date={date} onPick={setDivisionId} onErr={(e) => setToast({ type: 'err', text: errMsg(e) })} />
        : divisionId
          ? <DivisionView divisionId={divisionId} division={ctx.division} date={date} onToast={setToast} />
          : <p className="muted">No division assigned.</p>}
      <Toast msg={toast} onClose={() => setToast(null)} />
    </>
  )
}

function Overview({ date, onPick, onErr }) {
  const [rows, setRows] = useState(null)
  useEffect(() => {
    setRows(null)
    supabase.rpc('aadhar_summary', { p_date: date }).then(({ data, error }) => {
      if (error) onErr(error)
      setRows(data || [])
    })
  }, [date])
  if (!rows) return <p className="muted">Loading…</p>
  const t = rows.reduce((a, r) => ({
    offices: a.offices + Number(r.total_offices), updated: a.updated + Number(r.updated),
    txn: a.txn + Number(r.txn_total), gl: a.gl + Number(r.gl_total), cgst: a.cgst + Number(r.cgst_total),
    sgst: a.sgst + Number(r.sgst_total), amount: a.amount + Number(r.amount_total),
  }), { offices: 0, updated: 0, txn: 0, gl: 0, cgst: 0, sgst: 0, amount: 0 })
  return (
    <>
      <div className="stats">
        <Stat label="Total offices" value={t.offices} />
        <Stat label="Updated" value={t.updated} tone="ok" />
        <Stat label="Not updated" value={t.offices - t.updated} tone="bad" />
        <Stat label="Transactions" value={t.txn} />
        <Stat label="Aadhaar GL" value={t.gl} money /><Stat label="CGST" value={t.cgst} money />
        <Stat label="SGST" value={t.sgst} money /><Stat label="Total amount" value={t.amount} money />
      </div>
      <div className="card">
        <h3>All divisions — {fmtDate(date)}</h3>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Division</th><th className="num">Offices</th><th className="num">Updated</th><th className="num">Not updated</th><th>Progress</th><th className="num">Transactions</th><th className="num">Aadhaar GL</th><th className="num">CGST</th><th className="num">SGST</th><th className="num">Total amount</th></tr></thead>
            <tbody>
              {rows.map((r) => {
                const total = Number(r.total_offices), up = Number(r.updated)
                return (
                  <tr key={r.division_id} className="click" onClick={() => onPick(r.division_id)}>
                    <td><b>{r.division_name}</b></td>
                    <td className="num">{total}</td><td className="num ok-text">{up}</td><td className="num bad-text">{total - up}</td>
                    <td><Bar value={up} total={total} /></td>
                    <td className="num">{r.txn_total}</td><td className="num">{rupees(r.gl_total)}</td><td className="num">{rupees(r.cgst_total)}</td>
                    <td className="num">{rupees(r.sgst_total)}</td><td className="num"><b>{rupees(r.amount_total)}</b></td>
                  </tr>
                )
              })}
              {!rows.length && <tr><td colSpan={10} className="muted center-text">No divisions yet.</td></tr>}
            </tbody>
          </table>
        </div>
        <p className="muted small">Click a division to see its offices.</p>
      </div>
    </>
  )
}

function DivisionView({ divisionId, division, date, onToast }) {
  const [offices, setOffices] = useState(null)
  const [entries, setEntries] = useState([])
  const [filter, setFilter] = useState('all')
  const [sub, setSub] = useState('')
  const [q, setQ] = useState('')
  const [editing, setEditing] = useState(null)

  const load = useCallback(async () => {
    try {
      const [o, e] = await Promise.all([
        fetchAll(() => supabase.from('aadhar_station_list').select('id, sub_division, office_id, office_name, station_id')
          .eq('division_id', divisionId).eq('active', true).order('sub_division').order('office_name').order('station_id')),
        fetchAll(() => supabase.from('aadhar_entries').select('*').eq('division_id', divisionId).eq('entry_date', date).order('id')),
      ])
      setOffices(o); setEntries(e)
    } catch (err) { onToast({ type: 'err', text: errMsg(err) }) }
  }, [divisionId, date])

  useEffect(() => { setOffices(null); load() }, [load])
  useEffect(() => { const t = setInterval(load, 60000); return () => clearInterval(t) }, [load])

  const byOffice = useMemo(() => Object.fromEntries(entries.map((e) => [e.station_ref, e])), [entries])
  const rows = useMemo(() => (offices || []).map((o) => ({ ...o, entry: byOffice[o.id] })), [offices, byOffice])
  const subs = useMemo(() => [...new Set(rows.map((r) => r.sub_division))].sort(), [rows])

  if (!offices) return <p className="muted">Loading…</p>
  if (!offices.length) return <div className="card">No Aadhaar stations yet. Add Aadhaar Station IDs to offices on the <b>Office Details</b> page.</div>

  const inSub = rows.filter((r) => !sub || r.sub_division === sub)
  const updated = inSub.filter((r) => r.entry)
  const notUpdated = inSub.filter((r) => !r.entry)
  const tot = sumEntries(updated.map((r) => r.entry))
  const camps = updated.filter((r) => r.entry.entry_place === 'Camp').length
  const shown = (filter === 'done' ? updated : filter === 'pending' ? notUpdated : inSub)
    .filter((r) => !q || `${r.office_name} ${r.office_id} ${r.station_id}`.toLowerCase().includes(q.toLowerCase()))

  const pendingText = () => {
    const lines = notUpdated.map((r, i) => `${i + 1}. ${r.office_name}${r.station_id ? ` (${r.station_id})` : ''} - ${r.sub_division}`)
    return `*Aadhaar not updated - ${fmtDate(date)}*\n${division?.name || ''}${sub ? ` / ${sub}` : ''}\n\n${lines.join('\n')}\n\nPlease update here: ${division ? divisionLink(division.slug) : ''}`
  }

  const subStats = subs.map((s) => {
    const r = rows.filter((x) => x.sub_division === s)
    const u = r.filter((x) => x.entry).length
    return { s, total: r.length, u }
  })

  return (
    <>
      <div className="stats">
        <Stat label="Total offices" value={inSub.length} active={filter === 'all'} onClick={() => setFilter('all')} />
        <Stat label="Updated" value={updated.length} tone="ok" active={filter === 'done'} onClick={() => setFilter('done')} />
        <Stat label="Not updated" value={notUpdated.length} tone="bad" active={filter === 'pending'} onClick={() => setFilter('pending')} hint="Tap to see list" />
        <Stat label="Kits at camp" value={camps} />
      </div>
      <div className="stats">
        {COUNT_FIELDS.map((f) => <Stat key={f.key} label={f.short} value={tot[f.key]} />)}
        <Stat label="Total transactions" value={tot.total} />
      </div>
      <div className="stats">
        {AMOUNT_FIELDS.map((f) => <Stat key={f.key} label={f.short} value={tot[f.key]} money />)}
      </div>

      <div className="card">
        <h3>Sub divisions</h3>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Sub Division</th><th className="num">Offices</th><th className="num">Updated</th><th className="num">Not updated</th><th>Progress</th></tr></thead>
            <tbody>
              {subStats.map(({ s, total, u }) => (
                <tr key={s} className={`click ${sub === s ? 'sel' : ''}`} onClick={() => { setSub(sub === s ? '' : s); setFilter('pending') }}>
                  <td>{s || '—'}</td><td className="num">{total}</td><td className="num ok-text">{u}</td><td className="num bad-text">{total - u}</td>
                  <td><Bar value={u} total={total} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card">
        <div className="row between wrap gap">
          <h3 style={{ margin: 0 }}>
            {filter === 'pending' ? 'Not updated' : filter === 'done' ? 'Updated' : 'All offices'} — {fmtDate(date)}{sub ? ` · ${sub}` : ''}
          </h3>
          <div className="row wrap gap">
            {notUpdated.length > 0 && (
              <>
                <button className="btn sm" onClick={async () => { await copyText(pendingText()); onToast({ text: 'Not-updated list copied' }) }}>Copy not-updated list</button>
                <a className="btn sm" href={`https://wa.me/?text=${encodeURIComponent(pendingText())}`} target="_blank" rel="noreferrer">WhatsApp reminder</a>
              </>
            )}
            <button className="btn sm" onClick={() => downloadCSV(`aadhar_${division?.slug}_${date}.csv`, shown.map((r) => ({
              Date: date, 'Sub Division': r.sub_division, Office_id: r.office_id, office_name: r.office_name, Station_ID: r.station_id,
              Status: r.entry ? 'Updated' : 'Not updated', Place: r.entry?.entry_place ?? '', 'Camp details': r.entry?.camp_details ?? '', 'Camp address': r.entry?.camp_address ?? '',
              ...entryColumns(r.entry),
              'Updated by': r.entry?.submitted_by ?? '', 'Updated at': r.entry ? fmtTime(r.entry.updated_at) : '',
            })))}>Export CSV</button>
            <button className="btn sm" onClick={load}>Refresh</button>
          </div>
        </div>
        <div className="row wrap gap" style={{ margin: '10px 0' }}>
          <div className="seg">
            {[['all', 'All'], ['pending', 'Not updated'], ['done', 'Updated']].map(([k, l]) => (
              <button key={k} className={filter === k ? 'on' : ''} onClick={() => setFilter(k)}>{l}</button>
            ))}
          </div>
          <select value={sub} onChange={(e) => setSub(e.target.value)}>
            <option value="">All sub divisions</option>
            {subs.map((s) => <option key={s}>{s}</option>)}
          </select>
          <input className="grow" placeholder="Search office" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Sub Division</th><th>Office</th><th>Office ID</th><th>Station ID</th><th>Status</th><th>Place</th>{COUNT_FIELDS.map((f) => <th key={f.key} className="num">{f.short}</th>)}<th className="num">Total</th>{AMOUNT_FIELDS.map((f) => <th key={f.key} className="num">{f.short}</th>)}<th>By / at</th><th></th></tr></thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.id}>
                  <td>{r.sub_division}</td><td>{r.office_name}</td><td>{r.office_id}</td><td>{r.station_id}</td>
                  <td>{r.entry ? <span className="pill ok">Updated</span> : <span className="pill bad">Pending</span>}</td>
                  <td className="small">{r.entry ? (r.entry.entry_place === 'Camp' ? <span title={r.entry.camp_address}>Camp: {r.entry.camp_details}<br /><span className="muted">{r.entry.camp_address}</span></span> : 'Office') : ''}</td>
                  {COUNT_FIELDS.map((f) => <td key={f.key} className="num">{r.entry?.[f.key] ?? ''}</td>)}
                  <td className="num"><b>{r.entry?.total ?? ''}</b></td>
                  {AMOUNT_FIELDS.map((f) => <td key={f.key} className="num">{r.entry ? (f.key === 'amount' ? <b>{rupees(r.entry[f.key])}</b> : rupees(r.entry[f.key])) : ''}</td>)}
                  <td className="small muted">{r.entry ? `${r.entry.submitted_by || ''} ${fmtTime(r.entry.updated_at)}` : ''}</td>
                  <td><button className="btn sm" onClick={() => setEditing(r)}>{r.entry ? 'Edit' : 'Enter'}</button></td>
                </tr>
              ))}
              {!shown.length && <tr><td colSpan={18} className="muted center-text">Nothing to show.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
      {editing && <AdminEntry row={editing} divisionId={divisionId} date={date} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); onToast({ text: 'Saved' }) }} onErr={(e) => onToast({ type: 'err', text: errMsg(e) })} />}
    </>
  )
}

// Admin can enter/correct any date (no 7-day limit).
function AdminEntry({ row, divisionId, date, onClose, onSaved, onErr }) {
  const [v, setV] = useState({
    ...Object.fromEntries(COUNT_FIELDS.map((f) => [f.key, row.entry?.[f.key] ?? ''])),
    entry_place: row.entry?.entry_place || 'Office', camp_details: row.entry?.camp_details || '', camp_address: row.entry?.camp_address || '',
  })
  const [err, setErr] = useState('')
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value.replace(/\D/g, '') })
  const setText = (k) => (e) => setV({ ...v, [k]: e.target.value })
  const camp = v.entry_place === 'Camp'
  const save = async (e) => {
    e.preventDefault()
    if (camp && (!v.camp_details.trim() || !v.camp_address.trim())) return setErr('Enter the camp details and camp address')
    const { error } = await supabase.from('aadhar_entries').upsert({
      station_ref: row.id, entry_date: date, division_id: divisionId,
      ...Object.fromEntries(COUNT_FIELDS.map((f) => [f.key, Number(v[f.key] || 0)])),
      entry_place: v.entry_place, camp_details: camp ? v.camp_details.trim() : '', camp_address: camp ? v.camp_address.trim() : '',
      submitted_by: 'Admin',
    }, { onConflict: 'station_ref,entry_date' })
    if (error) return onErr(error)
    onSaved()
  }
  const del = async () => {
    if (!window.confirm('Delete this entry? The office will show as not updated.')) return
    const { error } = await supabase.from('aadhar_entries').delete().eq('id', row.entry.id)
    if (error) return onErr(error)
    onSaved()
  }
  return (
    <div className="modal-bg" onClick={onClose}>
      <form className="card modal" onClick={(e) => e.stopPropagation()} onSubmit={save}>
        <h3>{row.office_name}{row.station_id ? ` · ${row.station_id}` : ''}</h3>
        <p className="muted small">{row.sub_division} · Office ID {row.office_id} · {fmtDate(date)}</p>
        <div className="seg wide">
          {['Office', 'Camp'].map((p) => (
            <button key={p} type="button" className={v.entry_place === p ? 'on' : ''} onClick={() => setV({ ...v, entry_place: p })}>{p === 'Office' ? 'In office' : 'Camp'}</button>
          ))}
        </div>
        {camp && (
          <>
            <div className="field"><label>Camp details</label><input value={v.camp_details} onChange={setText('camp_details')} maxLength={200} /></div>
            <div className="field"><label>Camp address</label><textarea rows={2} value={v.camp_address} onChange={setText('camp_address')} maxLength={300} /></div>
          </>
        )}
        <div className="count-grid">
          {COUNT_FIELDS.map((f, i) => (
            <div className="field" key={f.key}><label>{f.label}</label><input inputMode="numeric" value={v[f.key]} onChange={set(f.key)} autoFocus={i === 0} /></div>
          ))}
        </div>
        <div className="amount-box">
          <div className="amount-row"><span>Total transactions</span><b>{countTotal(v)}</b></div>
          {AMOUNT_FIELDS.map((f) => (
            <div key={f.key} className={`amount-row ${f.key === 'amount' ? 'grand' : ''}`}><span>{f.label}</span><b>{rupees(calcAmounts(v)[f.key])}</b></div>
          ))}
        </div>
        {err && <div className="error">{err}</div>}
        <div className="row gap between">
          <div className="row gap"><button className="btn primary">Save</button><button type="button" className="btn" onClick={onClose}>Cancel</button></div>
          {row.entry && <button type="button" className="btn danger" onClick={del}>Delete entry</button>}
        </div>
      </form>
    </div>
  )
}

export function Stat({ label, value, tone, onClick, active, hint, money }) {
  return (
    <div className={`stat ${tone || ''} ${onClick ? 'click' : ''} ${active ? 'active' : ''}`} onClick={onClick}>
      <div className="stat-value">{money ? rupees(value) : Number(value).toLocaleString('en-IN')}</div>
      <div className="stat-label">{label}</div>
      {hint && <div className="stat-hint">{hint}</div>}
    </div>
  )
}

export function Bar({ value, total }) {
  const pct = total ? Math.round((value / total) * 100) : 0
  return (
    <div className="bar" title={`${pct}%`}>
      <div className="bar-fill" style={{ width: `${pct}%` }} />
      <span>{pct}%</span>
    </div>
  )
}
