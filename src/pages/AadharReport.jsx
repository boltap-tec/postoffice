import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../supabase'
import { useActiveDivision } from '../hooks'
import { fetchAll, todayIST, fmtDate, downloadCSV, errMsg } from '../utils'
import DivisionPicker from '../components/DivisionPicker'
import Toast from '../components/Toast'
import { Stat } from './AadharDashboard'
import { COUNT_FIELDS, AMOUNT_FIELDS, rupees, sumEntries, entryColumns } from '../aadhar'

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
      fetchAll(() => supabase.from('aadhar_entries').select('*')
        .eq('division_id', divisionId).gte('entry_date', from).lte('entry_date', to).order('entry_date').order('id')),
    ]).then(([o, e]) => { setOffices(o); setEntries(e) })
      .catch((e) => setToast({ type: 'err', text: errMsg(e) }))
  }, [divisionId, from, to])

  const officeById = useMemo(() => Object.fromEntries(offices.map((o) => [o.id, o])), [offices])
  const subs = useMemo(() => [...new Set(offices.map((o) => o.sub_division))].sort(), [offices])
  const days = Math.max(1, Math.round((new Date(to) - new Date(from)) / 86400000) + 1)

  const summary = useMemo(() => {
    if (!entries) return []
    const agg = Object.fromEntries(offices.filter((o) => o.active).map((o) => [o.id, { o, list: [] }]))
    for (const e of entries) (agg[e.station_ref] || (agg[e.station_ref] = { o: officeById[e.station_ref], list: [] })).list.push(e)
    return Object.values(agg).filter((a) => a.o && (!sub || a.o.sub_division === sub))
      .map((a) => ({ o: a.o, days: a.list.length, camps: a.list.filter((e) => e.entry_place === 'Camp').length, t: sumEntries(a.list) }))
  }, [entries, offices, officeById, sub])

  const tot = sumEntries(summary.map((a) => a.t))

  const exportSummary = () => downloadCSV(`aadhar_summary_${division?.slug}_${from}_to_${to}.csv`, summary.map((a) => ({
    'Sub Division': a.o.sub_division, Office_id: a.o.office_id, office_name: a.o.office_name, Station_ID: a.o.station_id,
    'Days updated': a.days, 'Days missed': Math.max(0, days - a.days), 'Camp days': a.camps, ...entryColumns(a.t),
  })))
  const exportDaily = () => downloadCSV(`aadhar_daily_${division?.slug}_${from}_to_${to}.csv`, entries
    .filter((e) => officeById[e.station_ref] && (!sub || officeById[e.station_ref].sub_division === sub))
    .map((e) => {
      const o = officeById[e.station_ref]
      return { Date: fmtDate(e.entry_date), 'Sub Division': o.sub_division, Office_id: o.office_id, office_name: o.office_name, Station_ID: o.station_id, Place: e.entry_place, 'Camp details': e.camp_details, 'Camp address': e.camp_address, ...entryColumns(e), 'Updated by': e.submitted_by || '' }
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
            {COUNT_FIELDS.map((f) => <Stat key={f.key} label={f.short} value={tot[f.key]} />)}
            <Stat label="Total transactions" value={tot.total} /><Stat label="Days in range" value={days} />
          </div>
          <div className="stats">
            {AMOUNT_FIELDS.map((f) => <Stat key={f.key} label={f.short} value={tot[f.key]} money />)}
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
                <thead><tr><th>Sub Division</th><th>Office</th><th>Office ID</th><th>Station</th><th className="num">Days updated</th><th className="num">Missed</th><th className="num">Camp days</th>{COUNT_FIELDS.map((f) => <th key={f.key} className="num">{f.short}</th>)}<th className="num">Total</th>{AMOUNT_FIELDS.map((f) => <th key={f.key} className="num">{f.short}</th>)}</tr></thead>
                <tbody>
                  {summary.map((a) => (
                    <tr key={a.o.id}>
                      <td>{a.o.sub_division}</td><td>{a.o.office_name}</td><td>{a.o.office_id}</td><td>{a.o.station_id}</td>
                      <td className="num">{a.days}</td><td className={`num ${days - a.days > 0 ? 'bad-text' : ''}`}>{Math.max(0, days - a.days)}</td>
                      <td className="num">{a.camps}</td>
                      {COUNT_FIELDS.map((f) => <td key={f.key} className="num">{a.t[f.key]}</td>)}
                      <td className="num"><b>{a.t.total}</b></td>
                      {AMOUNT_FIELDS.map((f) => <td key={f.key} className="num">{f.key === 'amount' ? <b>{rupees(a.t[f.key])}</b> : rupees(a.t[f.key])}</td>)}
                    </tr>
                  ))}
                  {!summary.length && <tr><td colSpan={16} className="muted center-text">No Aadhaar stations.</td></tr>}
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
