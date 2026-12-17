import { useEffect, useMemo, useState, useCallback } from 'react'
import { supabase } from '../supabase'
import { useActiveDivision } from '../hooks'
import { fetchAll, todayIST, fmtDate, fmtTime, copyText, downloadCSV, errMsg, divisionLink } from '../utils'
import DivisionPicker from '../components/DivisionPicker'
import Toast from '../components/Toast'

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
    n: a.n + Number(r.new_total), m: a.m + Number(r.mbu_total), o: a.o + Number(r.other_total),
  }), { offices: 0, updated: 0, n: 0, m: 0, o: 0 })
  return (
    <>
      <div className="stats">
        <Stat label="Total offices" value={t.offices} />
        <Stat label="Updated" value={t.updated} tone="ok" />
        <Stat label="Not updated" value={t.offices - t.updated} tone="bad" />
        <Stat label="New" value={t.n} /><Stat label="MBU" value={t.m} /><Stat label="Other" value={t.o} />
      </div>
      <div className="card">
        <h3>All divisions — {fmtDate(date)}</h3>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Division</th><th className="num">Offices</th><th className="num">Updated</th><th className="num">Not updated</th><th>Progress</th><th className="num">New</th><th className="num">MBU</th><th className="num">Other</th></tr></thead>
            <tbody>
              {rows.map((r) => {
                const total = Number(r.total_offices), up = Number(r.updated)
                return (
                  <tr key={r.division_id} className="click" onClick={() => onPick(r.division_id)}>
                    <td><b>{r.division_name}</b></td>
                    <td className="num">{total}</td><td className="num ok-text">{up}</td><td className="num bad-text">{total - up}</td>
                    <td><Bar value={up} total={total} /></td>
                    <td className="num">{r.new_total}</td><td className="num">{r.mbu_total}</td><td className="num">{r.other_total}</td>
                  </tr>
                )
              })}
              {!rows.length && <tr><td colSpan={8} className="muted center-text">No divisions yet.</td></tr>}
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
  const sum = (k) => updated.reduce((a, r) => a + r.entry[k], 0)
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
        <Stat label="New" value={sum('new_count')} />
        <Stat label="MBU" value={sum('mbu_count')} />
        <Stat label="Other" value={sum('other_count')} />
        <Stat label="Total transactions" value={sum('total')} />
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
              Status: r.entry ? 'Updated' : 'Not updated', New: r.entry?.new_count ?? '', MBU: r.entry?.mbu_count ?? '', Other: r.entry?.other_count ?? '', Total: r.entry?.total ?? '',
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
            <thead><tr><th>Sub Division</th><th>Office</th><th>Office ID</th><th>Station ID</th><th>Status</th><th className="num">New</th><th className="num">MBU</th><th className="num">Other</th><th className="num">Total</th><th>By / at</th><th></th></tr></thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.id}>
                  <td>{r.sub_division}</td><td>{r.office_name}</td><td>{r.office_id}</td><td>{r.station_id}</td>
                  <td>{r.entry ? <span className="pill ok">Updated</span> : <span className="pill bad">Pending</span>}</td>
                  <td className="num">{r.entry?.new_count ?? ''}</td><td className="num">{r.entry?.mbu_count ?? ''}</td>
                  <td className="num">{r.entry?.other_count ?? ''}</td><td className="num"><b>{r.entry?.total ?? ''}</b></td>
                  <td className="small muted">{r.entry ? `${r.entry.submitted_by || ''} ${fmtTime(r.entry.updated_at)}` : ''}</td>
                  <td><button className="btn sm" onClick={() => setEditing(r)}>{r.entry ? 'Edit' : 'Enter'}</button></td>
                </tr>
              ))}
              {!shown.length && <tr><td colSpan={11} className="muted center-text">Nothing to show.</td></tr>}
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
  const [v, setV] = useState({ new_count: row.entry?.new_count ?? '', mbu_count: row.entry?.mbu_count ?? '', other_count: row.entry?.other_count ?? '' })
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value.replace(/\D/g, '') })
  const save = async (e) => {
    e.preventDefault()
    const { error } = await supabase.from('aadhar_entries').upsert({
      station_ref: row.id, entry_date: date, division_id: divisionId,
      new_count: Number(v.new_count || 0), mbu_count: Number(v.mbu_count || 0), other_count: Number(v.other_count || 0),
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
        <div className="grid3">
          <div className="field"><label>New</label><input inputMode="numeric" value={v.new_count} onChange={set('new_count')} autoFocus /></div>
          <div className="field"><label>MBU</label><input inputMode="numeric" value={v.mbu_count} onChange={set('mbu_count')} /></div>
          <div className="field"><label>Other</label><input inputMode="numeric" value={v.other_count} onChange={set('other_count')} /></div>
        </div>
        <div className="row gap between">
          <div className="row gap"><button className="btn primary">Save</button><button type="button" className="btn" onClick={onClose}>Cancel</button></div>
          {row.entry && <button type="button" className="btn danger" onClick={del}>Delete entry</button>}
        </div>
      </form>
    </div>
  )
}

export function Stat({ label, value, tone, onClick, active, hint }) {
  return (
    <div className={`stat ${tone || ''} ${onClick ? 'click' : ''} ${active ? 'active' : ''}`} onClick={onClick}>
      <div className="stat-value">{Number(value).toLocaleString('en-IN')}</div>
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
