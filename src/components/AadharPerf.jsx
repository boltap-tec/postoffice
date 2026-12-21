import { useEffect, useRef, useState } from 'react'
import { todayIST, fmtDate, downloadCSV } from '../utils'
import { COUNT_FIELDS, AMOUNT_FIELDS, rupees, pct, statsOf } from '../aadhar'
import Icon from './Icon'
import ImageButton from './ImageButton'

export const monthStart = () => todayIST().slice(0, 8) + '01'

// Coloured page header used by the Aadhaar pages.
export function AadharHero({ title, sub, chips = [] }) {
  return (
    <section className="hero aadhar-hero">
      <div className="row gap" style={{ gap: 14 }}>
        <div className="hero-icon"><Icon name="id" size={26} /></div>
        <div>
          <h2>{title}</h2>
          {sub && <div className="hero-sub">{sub}</div>}
        </div>
      </div>
      {chips.filter(Boolean).length > 0 && (
        <div className="hero-chips">{chips.filter(Boolean).map((c, i) => <span key={i} className="hero-chip">{c}</span>)}</div>
      )}
    </section>
  )
}

export function SectionTitle({ icon, children }) {
  return <div className="section-title">{icon && <Icon name={icon} size={15} />}{children}</div>
}

// Column views for wide tables. Cells carry col-cnt / col-amt classes; the wrapper hides the other group.
export const VIEWS = [['all', 'All columns'], ['counts', 'Counts'], ['amounts', 'Amounts']]

// Wide table with ◀ ▶ scroll buttons, a column-view switch and a scroll hint, so users don't have to drag sideways.
export function WideTable({ children, view, onView, tools }) {
  const ref = useRef(null)
  const [edge, setEdge] = useState({ left: false, right: false })
  const check = () => {
    const el = ref.current
    if (!el) return
    const left = el.scrollLeft > 4
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 4
    // Keep the same object when nothing changed, so React skips the re-render.
    setEdge((p) => (p.left === left && p.right === right ? p : { left, right }))
  }
  // Re-measure after each render (cheap; a no-op when unchanged).
  useEffect(() => { check() })
  // Watch size changes of the scroller and of the table inside it.
  const child = ref.current?.firstElementChild
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(check)
    ro.observe(el)
    if (el.firstElementChild) ro.observe(el.firstElementChild)
    return () => ro.disconnect()
  }, [child])
  const go = (dir) => ref.current?.scrollBy({ left: dir * Math.max(240, ref.current.clientWidth * 0.7), behavior: 'smooth' })
  const scrollable = edge.left || edge.right
  return (
    <div className={`wide view-${view || 'all'}`}>
      <div className="wide-bar">
        {onView && (
          <div className="seg small-seg">
            {VIEWS.map(([k, l]) => <button key={k} type="button" className={view === k ? 'on' : ''} onClick={() => onView(k)}>{l}</button>)}
          </div>
        )}
        {tools}
        {scrollable && (
          <div className="row gap scroll-btns">
            <span className="muted small hide-sm">Scroll columns</span>
            <button type="button" className="btn sm icon-btn" disabled={!edge.left} onClick={() => go(-1)} aria-label="Scroll left">◀</button>
            <button type="button" className="btn sm icon-btn" disabled={!edge.right} onClick={() => go(1)} aria-label="Scroll right">▶</button>
          </div>
        )}
      </div>
      <div className={`table-wrap tall ${edge.left ? 'fade-l' : ''} ${edge.right ? 'fade-r' : ''}`} ref={ref} onScroll={check}>
        {children}
      </div>
    </div>
  )
}

export function rangeLabel(from, to) {
  return from === to ? fmtDate(from) : `${fmtDate(from)} to ${fmtDate(to)}`
}

export function Stat({ label, value, tone, onClick, active, hint, money, suffix, icon }) {
  return (
    <div className={`stat ${tone || ''} ${onClick ? 'click' : ''} ${active ? 'active' : ''}`} onClick={onClick}>
      {icon && <div className="stat-icon"><Icon name={icon} size={18} /></div>}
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
export function GroupTable({ title, label, groups, days, onPick, selected, exportName, hint, where }) {
  const [view, setView] = useState('all')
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

  const image = () => {
    const [heading, period] = title.split(' — ')
    const rows = (cells) => ({ rows: groups.map((g) => cells(g, g.name ?? (g.key || '—'))), total: groups.length > 1 ? cells(all, 'Total') : null })
    return {
      title: `Aadhaar: ${heading}`, division: where, sub: period,
      blocks: [
        { title: 'Update status', cols: [label, '#Offices', `#${upLabel}`, `#${missLabel}`, '#Update %', '#Nil perf.', '#Perf. %'],
          ...rows((g, name) => [name, g.offices, { t: g.full, tone: 'ok' }, { t: g.missed, tone: g.missed ? 'bad' : '' }, `${g.updPct}%`, { t: g.nil, tone: g.nil ? 'bad' : '' }, `${g.perfPct}%`]) },
        { title: 'Transactions and amount', cols: [label, ...COUNT_FIELDS.map((f) => `#${f.short}`), '#Total', '#Amount'],
          ...rows((g, name) => [name, ...COUNT_FIELDS.map((f) => g.t[f.key]), g.t.total, rupees(g.t.amount)]) },
      ],
    }
  }

  const Row = ({ g, name, total }) => (
    <tr className={`${onPick && !total ? 'click' : ''} ${selected && selected === g.key ? 'sel' : ''} ${total ? 'total-row' : ''}`}
      onClick={onPick && !total ? () => onPick(g.key) : undefined}>
      <td className="stick">{total ? <b>{name}</b> : name}</td>
      <td className="num">{g.offices}</td>
      <td className="num ok-text">{g.full}</td>
      <td className="num bad-text">{g.missed}</td>
      <td><Bar pct={g.updPct} /></td>
      <td className="num bad-text">{g.nil}</td>
      <td><Bar pct={g.perfPct} tone="blue" /></td>
      {COUNT_FIELDS.map((f) => <td key={f.key} className="num col-cnt">{g.t[f.key]}</td>)}
      <td className="num col-cnt"><b>{g.t.total}</b></td>
      <td className="num col-cnt">{pct(g.t.total, all.t.total)}%</td>
      {AMOUNT_FIELDS.map((f) => <td key={f.key} className="num col-amt">{f.key === 'amount' ? <b>{rupees(g.t[f.key])}</b> : rupees(g.t[f.key])}</td>)}
    </tr>
  )

  return (
    <div className="card">
      <div className="row between wrap gap">
        <h3 style={{ margin: 0 }}><span className="h3-icon"><Icon name="chart" size={16} /></span>{title}</h3>
        {exportName && <div className="row wrap gap"><ImageButton build={image} file={exportName.replace(/\.csv$/, '')} disabled={!groups.length} /><button className="btn sm c-green" onClick={() => downloadCSV(exportName, [...groups.map((g) => csvRow(g, g.name ?? g.key)), csvRow(all, 'TOTAL')])}>Export CSV</button></div>}
      </div>
      <WideTable view={view} onView={setView}>
        <table>
          <thead>
            <tr>
              <th className="stick">{label}</th><th className="num">Offices</th><th className="num">{upLabel}</th><th className="num">{missLabel}</th>
              <th>Update %</th><th className="num">Nil perf.</th><th title="Offices with at least one transaction">Performance %</th>
              {COUNT_FIELDS.map((f) => <th key={f.key} className="num col-cnt">{f.short}</th>)}
              <th className="num col-cnt">Total txn</th><th className="num col-cnt">Share %</th>
              {AMOUNT_FIELDS.map((f) => <th key={f.key} className="num col-amt">{f.short}</th>)}
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => <Row key={g.key} g={g} name={g.name ?? (g.key || '—')} />)}
            {!groups.length && <tr><td colSpan={20} className="muted center-text">Nothing to show.</td></tr>}
            {groups.length > 1 && <Row g={all} name="Total" total />}
          </tbody>
        </table>
      </WideTable>
      <p className="muted small">
        Update % = office-days updated out of {single ? 'offices' : `offices × ${days} days`}. Performance % = offices with at least one transaction. Nil perf. = offices with no transactions{single ? '' : ' in the whole period'}.{hint ? ` ${hint}` : ''}
      </p>
    </div>
  )
}
