import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../supabase'
import { useActiveDivision } from '../hooks'
import { fetchAll, todayIST, fmtDate, downloadCSV, errMsg } from '../utils'
import DivisionPicker from '../components/DivisionPicker'
import Toast from '../components/Toast'
import { Stat, RangePicker, GroupTable, rangeLabel, monthStart } from '../components/AadharPerf'
import { COUNT_FIELDS, AMOUNT_FIELDS, rupees, entryColumns, daysInRange, officeRows, statsOf, groupStats, pct } from '../aadhar'

export default function AadharReport() {
  const ctx = useActiveDivision()
  const { divisionId, division } = ctx
  const [from, setFrom] = useState(monthStart())
  const [to, setTo] = useState(todayIST())
  const [sub, setSub] = useState('')
  const [show, setShow] = useState('all')
  const [sort, setSort] = useState('sub')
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
  const days = daysInRange(from, to)

  // Active stations, plus inactive ones that still have entries in the range.
  const rows = useMemo(() => {
    if (!entries) return []
    const withEntries = new Set(entries.map((e) => e.station_ref))
    return officeRows(offices.filter((o) => o.active || withEntries.has(o.id)), entries)
  }, [entries, offices])
  const subGroups = useMemo(() => groupStats(rows, (r) => r.sub_division, days), [rows, days])
  const subs = subGroups.map((g) => g.key)

  const inSub = rows.filter((r) => !sub || r.sub_division === sub)
  const all = statsOf(inSub, days)
  const tot = all.t
  const summary = inSub
    .filter((r) => show === 'all' || (show === 'nil' ? !r.t.total : show === 'pending' ? r.days < days : r.days >= days))
    .slice()
    .sort(sort === 'high' ? (a, b) => b.t.total - a.t.total || b.t.amount - a.t.amount
      : sort === 'low' ? (a, b) => a.t.total - b.t.total || a.t.amount - b.t.amount : () => 0)

  const exportSummary = () => downloadCSV(`aadhar_summary_${division?.slug}_${from}_to_${to}.csv`, summary.map((a) => ({
    'Sub Division': a.sub_division, Office_id: a.office_id, office_name: a.office_name, Station_ID: a.station_id,
    'Days updated': a.days, 'Days missed': Math.max(0, days - a.days), 'Update %': pct(a.days, days), 'Camp days': a.camps,
    'Nil performance': a.t.total ? 'No' : 'Yes', ...entryColumns(a.t), 'Share of transactions %': pct(a.t.total, tot.total),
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
        <RangePicker from={from} to={to} onChange={(f, t) => { setFrom(f); setTo(t) }} />
        <div className="field" style={{ margin: 0 }}>
          <label>Sub Division</label>
          <select value={sub} onChange={(e) => setSub(e.target.value)}>
            <option value="">All</option>
            {subs.map((s) => <option key={s} value={s}>{s || '—'}</option>)}
          </select>
        </div>
      </div>
      {!divisionId ? <p className="muted">Select a division.</p> : !entries ? <p className="muted">Loading…</p> : (
        <>
          <div className="stats">
            <Stat label="Offices" value={all.offices} />
            <Stat label="Days in range" value={days} />
            <Stat label={days === 1 ? 'Not updated' : 'Missed a day'} value={all.missed} tone="bad" active={show === 'pending'} onClick={() => setShow(show === 'pending' ? 'all' : 'pending')} />
            <Stat label="Nil performance" value={all.nil} tone="bad" active={show === 'nil'} onClick={() => setShow(show === 'nil' ? 'all' : 'nil')} hint="No transactions" />
            <Stat label="Update %" value={all.updPct} suffix="%" />
            <Stat label="Performance %" value={all.perfPct} suffix="%" />
          </div>
          <div className="stats">
            {COUNT_FIELDS.map((f) => <Stat key={f.key} label={f.short} value={tot[f.key]} />)}
            <Stat label="Total transactions" value={tot.total} />
          </div>
          <div className="stats">
            {AMOUNT_FIELDS.map((f) => <Stat key={f.key} label={f.short} value={tot[f.key]} money />)}
          </div>

          <GroupTable title={`Sub division wise consolidated — ${rangeLabel(from, to)}`} label="Sub Division" groups={subGroups} days={days}
            selected={sub} onPick={(s) => setSub(sub === s ? '' : s)} exportName={`aadhar_subdivisions_${division?.slug}_${from}_to_${to}.csv`} />

          <div className="card">
            <div className="row between wrap gap">
              <h3 style={{ margin: 0 }}>Office wise performance — {rangeLabel(from, to)}{sub ? ` · ${sub}` : ''}</h3>
              <div className="row gap">
                <button className="btn sm" onClick={exportSummary}>Export summary</button>
                <button className="btn sm" onClick={exportDaily}>Export day-wise</button>
              </div>
            </div>
            <div className="row wrap gap" style={{ margin: '10px 0' }}>
              <div className="seg">
                {[['all', 'All'], ['pending', days === 1 ? 'Not updated' : 'Missed a day'], ['done', 'Updated'], ['nil', 'Nil performance']].map(([k, l]) => (
                  <button key={k} className={show === k ? 'on' : ''} onClick={() => setShow(k)}>{l}</button>
                ))}
              </div>
              <select value={sort} onChange={(e) => setSort(e.target.value)}>
                <option value="sub">Sort: sub division</option>
                <option value="high">Sort: highest transactions</option>
                <option value="low">Sort: lowest transactions</option>
              </select>
            </div>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Sub Division</th><th>Office</th><th>Office ID</th><th>Station</th><th className="num">Days updated</th><th className="num">Missed</th><th className="num">Update %</th><th className="num">Camp days</th>{COUNT_FIELDS.map((f) => <th key={f.key} className="num">{f.short}</th>)}<th className="num">Total</th><th className="num">Share %</th>{AMOUNT_FIELDS.map((f) => <th key={f.key} className="num">{f.short}</th>)}</tr></thead>
                <tbody>
                  {summary.map((a) => (
                    <tr key={a.id}>
                      <td>{a.sub_division}</td><td>{a.office_name}{!a.t.total && <span className="pill warn" style={{ marginLeft: 6 }}>Nil</span>}</td><td>{a.office_id}</td><td>{a.station_id}</td>
                      <td className="num">{a.days}</td><td className={`num ${days - a.days > 0 ? 'bad-text' : ''}`}>{Math.max(0, days - a.days)}</td>
                      <td className="num">{pct(a.days, days)}%</td>
                      <td className="num">{a.camps}</td>
                      {COUNT_FIELDS.map((f) => <td key={f.key} className="num">{a.t[f.key]}</td>)}
                      <td className="num"><b>{a.t.total}</b></td>
                      <td className="num small">{pct(a.t.total, tot.total)}%</td>
                      {AMOUNT_FIELDS.map((f) => <td key={f.key} className="num">{f.key === 'amount' ? <b>{rupees(a.t[f.key])}</b> : rupees(a.t[f.key])}</td>)}
                    </tr>
                  ))}
                  {!summary.length && <tr><td colSpan={20} className="muted center-text">Nothing to show.</td></tr>}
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
