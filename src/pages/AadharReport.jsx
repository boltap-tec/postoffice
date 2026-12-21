import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../supabase'
import { useActiveDivision } from '../hooks'
import { fetchAll, todayIST, fmtDate, downloadCSV, copyText, divisionLink, errMsg } from '../utils'
import DivisionPicker from '../components/DivisionPicker'
import Toast from '../components/Toast'
import { Stat, RangePicker, GroupTable, rangeLabel, monthStart, AadharHero, SectionTitle, WideTable } from '../components/AadharPerf'
import Icon from '../components/Icon'
import ImageButton from '../components/ImageButton'
import { COUNT_FIELDS, AMOUNT_FIELDS, rupees, entryColumns, daysInRange, officeRows, statsOf, groupStats, pct, notUpdatedText, officeListBlock, officeFiguresBlock } from '../aadhar'

export default function AadharReport() {
  const ctx = useActiveDivision()
  const { divisionId, division } = ctx
  const [from, setFrom] = useState(monthStart())
  const [to, setTo] = useState(todayIST())
  const [sub, setSub] = useState('')
  const [show, setShow] = useState('all')
  const [sort, setSort] = useState('sub')
  const [view, setView] = useState('all')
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

  // Stations since made inactive are left out: their offices need no reminder.
  const notUpdated = inSub.filter((r) => r.active && r.days < days)
  const reminder = division ? notUpdatedText({ rows: notUpdated, label: rangeLabel(from, to), where: `${division.name}${sub ? ` / ${sub}` : ''}`, link: divisionLink(division.slug), days }) : ''

  const showName = { all: 'All offices', pending: days === 1 ? 'Not updated' : 'Missed a day', done: 'Updated', nil: 'Nil performance' }[show]
  const image = () => ({
    title: show === 'nil' ? 'Aadhaar: Nil Performance' : show === 'pending' ? 'Aadhaar: Not Updated' : 'Aadhaar Report', division: `${division.name}${sub ? ` / ${sub}` : ''}`, sub: rangeLabel(from, to),
    blocks: [
      { stats: [['Offices', all.offices], [days === 1 ? 'Not updated' : 'Missed a day', all.missed, 'bad'], ['Nil performance', all.nil, 'warn'], ['Update %', `${all.updPct}%`], ['Transactions', tot.total, 'ok'], ['Amount', rupees(tot.amount), 'ok']] },
      show === 'pending' || show === 'nil' ? officeListBlock(showName, summary, show === 'pending' ? days : 1) : officeFiguresBlock(`Office wise: ${showName}`, summary, days),
    ],
  })

  const exportSummary = () => downloadCSV(`aadhar_summary_${division?.slug}_${from}_to_${to}.csv`, summary.map((a) => ({
    'Sub Division': a.sub_division, Office_id: a.office_id, office_name: a.office_name, Station_ID: a.station_id,
    'Days updated': a.days, 'Days missed': Math.max(0, days - a.days), 'Update %': pct(a.days, days), 'Camp days': a.camps,
    'Nil performance': a.t.total ? 'No' : 'Yes', ...entryColumns(a.t), 'Share of transactions %': pct(a.t.total, tot.total),
  })))
  const exportDaily = () => downloadCSV(`aadhar_daily_${division?.slug}_${from}_to_${to}.csv`, entries
    .filter((e) => officeById[e.station_ref] && (!sub || officeById[e.station_ref].sub_division === sub))
    .map((e) => {
      const o = officeById[e.station_ref]
      return { Date: fmtDate(e.entry_date), 'Sub Division': o.sub_division, Office_id: o.office_id, office_name: o.office_name, Station_ID: o.station_id, Place: e.entry_place, 'Camp details': e.camp_details, 'Camp address': e.camp_address, 'Operator ID': e.operator_id || '', ...entryColumns(e), 'Updated by': e.submitted_by || '' }
    }))

  return (
    <>
      <AadharHero title="Aadhaar Report" sub={`Consolidated performance · ${rangeLabel(from, to)}`}
        chips={[division?.name, `${days} day${days === 1 ? '' : 's'}`, sub]} />
      <div className="card row wrap gap filter-card" style={{ alignItems: 'flex-end' }}>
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
          <SectionTitle icon="office">Update status</SectionTitle>
          <div className="stats">
            <Stat icon="office" label="Offices" value={all.offices} tone="info" />
            <Stat icon="calendar" label="Days in range" value={days} tone="amber" />
            <Stat icon="calendar" label={days === 1 ? 'Not updated' : 'Missed a day'} value={all.missed} tone="bad" active={show === 'pending'} onClick={() => setShow(show === 'pending' ? 'all' : 'pending')} />
            <Stat icon="report" label="Nil performance" value={all.nil} tone="warn" active={show === 'nil'} onClick={() => setShow(show === 'nil' ? 'all' : 'nil')} hint="No transactions" />
            <Stat icon="chart" label="Update %" value={all.updPct} suffix="%" tone="violet" />
            <Stat icon="chart" label="Performance %" value={all.perfPct} suffix="%" tone="teal" />
          </div>
          <SectionTitle icon="users">Transactions</SectionTitle>
          <div className="stats">
            {COUNT_FIELDS.map((f) => <Stat key={f.key} label={f.short} value={tot[f.key]} tone="info soft" />)}
            <Stat icon="layers" label="Total transactions" value={tot.total} tone="info solid" />
          </div>
          <SectionTitle icon="rupee">Amount collected</SectionTitle>
          <div className="stats">
            {AMOUNT_FIELDS.map((f) => <Stat key={f.key} icon={f.key === 'amount' ? 'rupee' : undefined} label={f.short} value={tot[f.key]} money tone={f.key === 'amount' ? 'ok solid' : 'ok soft'} />)}
          </div>

          <GroupTable title={`Sub division wise consolidated — ${rangeLabel(from, to)}`} label="Sub Division" groups={subGroups} days={days} where={division?.name}
            selected={sub} onPick={(s) => setSub(sub === s ? '' : s)} exportName={`aadhar_subdivisions_${division?.slug}_${from}_to_${to}.csv`} />

          <div className="card">
            <div className="row between wrap gap">
              <h3 style={{ margin: 0 }}><span className="h3-icon"><Icon name="office" size={16} /></span>Office wise performance — {rangeLabel(from, to)}{sub ? ` · ${sub}` : ''}</h3>
              <div className="row wrap gap">
                {notUpdated.length > 0 && (
                  <>
                    <button className="btn sm" onClick={async () => { if (await copyText(reminder)) setToast({ text: `${notUpdated.length} not-updated offices copied` }) }}>Copy not-updated list</button>
                    <a className="btn sm c-wa" href={`https://wa.me/?text=${encodeURIComponent(reminder)}`} target="_blank" rel="noreferrer">WhatsApp not-updated ({notUpdated.length})</a>
                  </>
                )}
                <ImageButton build={image} file={`aadhar_report_${show}_${division?.slug}_${from}_to_${to}`} disabled={!summary.length} />
                <button className="btn sm c-green" onClick={exportSummary}>Export summary</button>
                <button className="btn sm c-green" onClick={exportDaily}>Export day-wise</button>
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
            <WideTable view={view} onView={setView}>
              <table>
                <thead><tr><th className="stick">Office</th><th>Sub Division</th><th>Office ID</th><th>Station</th><th className="num">Days updated</th><th className="num">Missed</th><th className="num">Update %</th><th className="num">Camp days</th>{COUNT_FIELDS.map((f) => <th key={f.key} className="num col-cnt">{f.short}</th>)}<th className="num col-cnt">Total</th><th className="num col-cnt">Share %</th>{AMOUNT_FIELDS.map((f) => <th key={f.key} className="num col-amt">{f.short}</th>)}</tr></thead>
                <tbody>
                  {summary.map((a) => (
                    <tr key={a.id}>
                      <td className="stick"><b>{a.office_name}</b>{!a.t.total && <span className="pill warn" style={{ marginLeft: 6 }}>Nil</span>}</td><td className="small">{a.sub_division}</td><td>{a.office_id}</td><td>{a.station_id}</td>
                      <td className="num">{a.days}</td><td className={`num ${days - a.days > 0 ? 'bad-text' : ''}`}>{Math.max(0, days - a.days)}</td>
                      <td className="num">{pct(a.days, days)}%</td>
                      <td className="num">{a.camps}</td>
                      {COUNT_FIELDS.map((f) => <td key={f.key} className="num col-cnt">{a.t[f.key]}</td>)}
                      <td className="num col-cnt"><b>{a.t.total}</b></td>
                      <td className="num small col-cnt">{pct(a.t.total, tot.total)}%</td>
                      {AMOUNT_FIELDS.map((f) => <td key={f.key} className="num col-amt">{f.key === 'amount' ? <b>{rupees(a.t[f.key])}</b> : rupees(a.t[f.key])}</td>)}
                    </tr>
                  ))}
                  {!summary.length && <tr><td colSpan={20} className="muted center-text">Nothing to show.</td></tr>}
                </tbody>
              </table>
            </WideTable>
          </div>
        </>
      )}
      <Toast msg={toast} onClose={() => setToast(null)} />
    </>
  )
}
