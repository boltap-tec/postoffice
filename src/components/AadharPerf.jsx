import { todayIST, fmtDate, downloadCSV } from '../utils'
import { COUNT_FIELDS, AMOUNT_FIELDS, rupees, pct, statsOf } from '../aadhar'

export const monthStart = () => todayIST().slice(0, 8) + '01'

export function rangeLabel(from, to) {
  return from === to ? fmtDate(from) : `${fmtDate(from)} to ${fmtDate(to)}`
}

export function Stat({ label, value, tone, onClick, active, hint, money, suffix }) {
  return (
    <div className={`stat ${tone || ''} ${onClick ? 'click' : ''} ${active ? 'active' : ''}`} onClick={onClick}>
      <div className="stat-value">{money ? rupees(value) : Number(value).toLocaleString('en-IN')}{suffix || ''}</div>
      <div className="stat-label">{label}</div>
      {hint && <div className="stat-hint">{hint}</div>}
    </div>
  )
}

export function Bar({ value, total, pct: p, tone }) {
  const v = p ?? (total ? Math.round((value / total) * 100) : 0)
  return (
    <div className={`bar ${tone || ''}`} title={`${v}%`}>
      <div className="bar-fill" style={{ width: `${Math.min(100, v)}%` }} />
      <span>{v}%</span>
    </div>
  )
}

// From / To dates with quick buttons.
export function RangePicker({ from, to, onChange }) {
  const quick = [
    ['Today', todayIST(), todayIST()],
    ['Yesterday', todayIST(-1), todayIST(-1)],
    ['Last 7 days', todayIST(-6), todayIST()],
    ['This month', monthStart(), todayIST()],
  ]
  return (
    <>
      <div className="field" style={{ margin: 0 }}>
        <label>From</label>
        <input type="date" value={from} max={to} onChange={(e) => e.target.value && onChange(e.target.value, to)} />
      </div>
      <div className="field" style={{ margin: 0 }}>
        <label>To</label>
        <input type="date" value={to} min={from} max={todayIST()} onChange={(e) => e.target.value && onChange(from, e.target.value)} />
      </div>
      <div className="row wrap gap">
        {quick.map(([l, f, t]) => (
          <button key={l} className={`btn sm ${from === f && to === t ? 'primary' : ''}`} onClick={() => onChange(f, t)}>{l}</button>
        ))}
      </div>
    </>
  )
}

// Consolidated performance table: one row per group (sub division or division) plus a total row.
export function GroupTable({ title, label, groups, days, onPick, selected, exportName, hint }) {
  const all = statsOf([], days)
  for (const g of groups) {
    all.offices += g.offices; all.full += g.full; all.missed += g.missed; all.nil += g.nil
    all.active += g.active; all.updatedDays += g.updatedDays
    for (const k of Object.keys(all.t)) all.t[k] += g.t[k]
  }
  all.updPct = pct(all.updatedDays, all.offices * days)
  all.perfPct = pct(all.active, all.offices)
  const single = days === 1
  const upLabel = single ? 'Updated' : 'Updated all days'
  const missLabel = single ? 'Not updated' : 'Missed a day'

  const csvRow = (g, name) => ({
    [label]: name, Offices: g.offices, [upLabel]: g.full, [missLabel]: g.missed, 'Update %': g.updPct,
    'Nil performance offices': g.nil, 'Performing offices': g.active, 'Performance %': g.perfPct,
    ...Object.fromEntries(COUNT_FIELDS.map((f) => [f.label, g.t[f.key]])),
    'Total transactions': g.t.total, 'Share of transactions %': pct(g.t.total, all.t.total),
    ...Object.fromEntries(AMOUNT_FIELDS.map((f) => [f.label, g.t[f.key]])),
  })

  const Row = ({ g, name, total }) => (
    <tr className={`${onPick && !total ? 'click' : ''} ${selected && selected === g.key ? 'sel' : ''} ${total ? 'total-row' : ''}`}
      onClick={onPick && !total ? () => onPick(g.key) : undefined}>
      <td>{total ? <b>{name}</b> : name}</td>
      <td className="num">{g.offices}</td>
      <td className="num ok-text">{g.full}</td>
      <td className="num bad-text">{g.missed}</td>
      <td><Bar pct={g.updPct} /></td>
      <td className="num bad-text">{g.nil}</td>
      <td><Bar pct={g.perfPct} tone="blue" /></td>
      {COUNT_FIELDS.map((f) => <td key={f.key} className="num">{g.t[f.key]}</td>)}
      <td className="num"><b>{g.t.total}</b></td>
      <td className="num">{pct(g.t.total, all.t.total)}%</td>
      {AMOUNT_FIELDS.map((f) => <td key={f.key} className="num">{f.key === 'amount' ? <b>{rupees(g.t[f.key])}</b> : rupees(g.t[f.key])}</td>)}
    </tr>
  )

  return (
    <div className="card">
      <div className="row between wrap gap">
        <h3 style={{ margin: 0 }}>{title}</h3>
        {exportName && <button className="btn sm" onClick={() => downloadCSV(exportName, [...groups.map((g) => csvRow(g, g.name ?? g.key)), csvRow(all, 'TOTAL')])}>Export CSV</button>}
      </div>
      <div className="table-wrap" style={{ marginTop: 10 }}>
        <table>
          <thead>
            <tr>
              <th>{label}</th><th className="num">Offices</th><th className="num">{upLabel}</th><th className="num">{missLabel}</th>
              <th>Update %</th><th className="num">Nil perf.</th><th title="Offices with at least one transaction">Performance %</th>
              {COUNT_FIELDS.map((f) => <th key={f.key} className="num">{f.short}</th>)}
              <th className="num">Total txn</th><th className="num">Share %</th>
              {AMOUNT_FIELDS.map((f) => <th key={f.key} className="num">{f.short}</th>)}
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => <Row key={g.key} g={g} name={g.name ?? (g.key || '—')} />)}
            {!groups.length && <tr><td colSpan={20} className="muted center-text">Nothing to show.</td></tr>}
            {groups.length > 1 && <Row g={all} name="Total" total />}
          </tbody>
        </table>
      </div>
      <p className="muted small">
        Update % = office-days updated out of {single ? 'offices' : `offices × ${days} days`}. Performance % = offices with at least one transaction. Nil perf. = offices with no transactions{single ? '' : ' in the whole period'}.{hint ? ` ${hint}` : ''}
      </p>
    </div>
  )
}
