import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../supabase'
import { useActiveDivision } from '../hooks'
import { fetchAll, todayIST, fmtDate, downloadCSV, errMsg } from '../utils'
import DivisionPicker from '../components/DivisionPicker'
import Toast from '../components/Toast'
import { Stat } from './AadharDashboard'

const monthStart = () => todayIST().slice(0, 8) + '01'

export default function AadharReport() {
  const ctx = useActiveDivision()
  const { divisionId, division } = ctx
  const [from, setFrom] = useState(monthStart())
  const [to, setTo] = useState(todayIST())
  const [sub, setSub] = useState('')
  const [offices, setOffices] = useState([])
  const [entries, setEntries] = useState(null)
  const [toast, setToast] = useState(null)

  useEffect(() => {
    if (!divisionId) { setOffices([]); setEntries(null); return }
    setEntries(null)
    Promise.all([
      fetchAll(() => supabase.from('aadhar_station_list').select('id, sub_division, office_id, office_name, station_id, active').eq('division_id', divisionId).order('sub_division').order('office_name')),
      fetchAll(() => supabase.from('aadhar_entries').select('station_ref, entry_date, new_count, mbu_count, other_count, total, submitted_by')
        .eq('division_id', divisionId).gte('entry_date', from).lte('entry_date', to).order('entry_date').order('id')),
    ]).then(([o, e]) => { setOffices(o); setEntries(e) })
      .catch((e) => setToast({ type: 'err', text: errMsg(e) }))
  }, [divisionId, from, to])

  const officeById = useMemo(() => Object.fromEntries(offices.map((o) => [o.id, o])), [offices])
  const subs = useMemo(() => [...new Set(offices.map((o) => o.sub_division))].sort(), [offices])
  const days = Math.max(1, Math.round((new Date(to) - new Date(from)) / 86400000) + 1)

  const summary = useMemo(() => {
    if (!entries) return []
    const agg = Object.fromEntries(offices.filter((o) => o.active).map((o) => [o.id, { o, days: 0, n: 0, m: 0, x: 0 }]))
    for (const e of entries) {
      const a = agg[e.station_ref] || (agg[e.station_ref] = { o: officeById[e.station_ref], days: 0, n: 0, m: 0, x: 0 })
      a.days++; a.n += e.new_count; a.m += e.mbu_count; a.x += e.other_count
    }
    return Object.values(agg).filter((a) => a.o && (!sub || a.o.sub_division === sub))
  }, [entries, offices, officeById, sub])

  const tot = summary.reduce((t, a) => ({ n: t.n + a.n, m: t.m + a.m, x: t.x + a.x }), { n: 0, m: 0, x: 0 })

  const exportSummary = () => downloadCSV(`aadhar_summary_${division?.slug}_${from}_to_${to}.csv`, summary.map((a) => ({
    'Sub Division': a.o.sub_division, Office_id: a.o.office_id, office_name: a.o.office_name, Station_ID: a.o.station_id,
    'Days updated': a.days, 'Days missed': Math.max(0, days - a.days), New: a.n, MBU: a.m, Other: a.x, Total: a.n + a.m + a.x,
  })))
  const exportDaily = () => downloadCSV(`aadhar_daily_${division?.slug}_${from}_to_${to}.csv`, entries
    .filter((e) => officeById[e.station_ref] && (!sub || officeById[e.station_ref].sub_division === sub))
    .map((e) => {
      const o = officeById[e.station_ref]
      return { Date: fmtDate(e.entry_date), 'Sub Division': o.sub_division, Office_id: o.office_id, office_name: o.office_name, Station_ID: o.station_id, New: e.new_count, MBU: e.mbu_count, Other: e.other_count, Total: e.total, 'Updated by': e.submitted_by || '' }
    }))

  return (
    <>
      <h2>Aadhaar Report</h2>
      <div className="card row wrap gap" style={{ alignItems: 'flex-end' }}>
        <DivisionPicker ctx={ctx} />
        <div className="field" style={{ margin: 0 }}><label>From</label><input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></div>
        <div className="field" style={{ margin: 0 }}><label>To</label><input type="date" value={to} min={from} max={todayIST()} onChange={(e) => setTo(e.target.value)} /></div>
        <div className="field" style={{ margin: 0 }}>
          <label>Sub Division</label>
          <select value={sub} onChange={(e) => setSub(e.target.value)}>
            <option value="">All</option>
            {subs.map((s) => <option key={s}>{s}</option>)}
          </select>
        </div>
      </div>
      {!divisionId ? <p className="muted">Select a division.</p> : !entries ? <p className="muted">Loading…</p> : (
        <>
          <div className="stats">
            <Stat label="New" value={tot.n} /><Stat label="MBU" value={tot.m} /><Stat label="Other" value={tot.x} />
            <Stat label="Total" value={tot.n + tot.m + tot.x} /><Stat label="Days in range" value={days} />
          </div>
          <div className="card">
            <div className="row between wrap gap">
              <h3 style={{ margin: 0 }}>Office-wise {fmtDate(from)} to {fmtDate(to)}</h3>
              <div className="row gap">
                <button className="btn sm" onClick={exportSummary}>Export summary</button>
                <button className="btn sm" onClick={exportDaily}>Export day-wise</button>
              </div>
            </div>
            <div className="table-wrap" style={{ marginTop: 10 }}>
              <table>
                <thead><tr><th>Sub Division</th><th>Office</th><th>Office ID</th><th>Station</th><th className="num">Days updated</th><th className="num">Missed</th><th className="num">New</th><th className="num">MBU</th><th className="num">Other</th><th className="num">Total</th></tr></thead>
                <tbody>
                  {summary.map((a) => (
                    <tr key={a.o.id}>
                      <td>{a.o.sub_division}</td><td>{a.o.office_name}</td><td>{a.o.office_id}</td><td>{a.o.station_id}</td>
                      <td className="num">{a.days}</td><td className={`num ${days - a.days > 0 ? 'bad-text' : ''}`}>{Math.max(0, days - a.days)}</td>
                      <td className="num">{a.n}</td><td className="num">{a.m}</td><td className="num">{a.x}</td><td className="num"><b>{a.n + a.m + a.x}</b></td>
                    </tr>
                  ))}
                  {!summary.length && <tr><td colSpan={10} className="muted center-text">No Aadhaar stations.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
      <Toast msg={toast} onClose={() => setToast(null)} />
    </>
  )
}
