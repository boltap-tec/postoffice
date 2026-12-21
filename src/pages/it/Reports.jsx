import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../../supabase'
import { fetchAll, errMsg, fmtDate, fmtNum, todayIST, finYearStart } from '../../utils'
import { writeWorkbook } from '../../excel'
import ImageButton from '../../components/ImageButton'
import ItShell from './ItShell'
import { useIt, byId, officeOf, statusKinds, assetKinder, StatusPill } from './data'

const sortTxt = (a, b) => String(a).localeCompare(String(b))

// ---- Office asset report: everything one office holds, printable ----
function OfficeReport({ divisionId, division }) {
  const it = useIt(divisionId, ['offices', 'statuses', 'assets'])
  const [office, setOffice] = useState('')
  const [hist, setHist] = useState(null)
  const offices = byId(it.offices)
  const kind = statusKinds(it.statuses)
  const all = useMemo(() => it.assets.map((a) => ({ ...a, officeName: officeOf(a, offices) })), [it.assets, it.offices])
  const names = [...new Set(all.map((a) => a.officeName).filter(Boolean))].sort(sortTxt)
  const mine = all.filter((a) => a.officeName === office)
  const groups = {}
  mine.forEach((a) => { (groups[a.category || 'Other'] ||= []).push(a) })

  useEffect(() => {
    setHist(null)
    const ids = mine.map((a) => a.id)
    if (!ids.length) return
    const chunk = ids.slice(0, 300)
    Promise.all([
      supabase.from('it_services').select('service_date, description, total, asset_ref').in('asset_ref', chunk),
      supabase.from('it_transfers').select('transfer_date, from_office, to_office, asset_ref').in('asset_ref', chunk),
    ]).then(([s, t]) => setHist({ services: s.data || [], transfers: t.data || [] }))
  }, [office, it.assets.length])

  const serial = Object.fromEntries(mine.map((a) => [a.id, a.serial_no || a.asset_code]))
  const image = () => ({
    title: 'Office Asset Report', division: division?.name, sub: `${office}: ${mine.length} assets`,
    blocks: [
      { title: 'Assets', cols: ['Serial no', 'Make / Model', 'Branch', 'Installed', 'Status'],
        rows: Object.entries(groups).sort(([a], [b]) => sortTxt(a, b)).flatMap(([c, xs]) => [{ group: `${c} (${xs.length})` },
          ...xs.map((a) => [a.serial_no || a.asset_code, [a.make, a.model].filter(Boolean).join(' · '), a.branch, fmtDate(a.install_date), { t: a.status, tone: { working: 'ok', faulty: 'bad' }[kind(a.status)] }])]) },
      ...(hist?.services.length ? [{ title: 'Service history', cols: ['Date', 'Serial no', 'Work done', '#Total ₹'],
        rows: hist.services.map((s) => [fmtDate(s.service_date), serial[s.asset_ref], s.description, fmtNum(s.total)]) }] : []),
      ...(hist?.transfers.length ? [{ title: 'Transfers', cols: ['Date', 'Serial no', 'From', 'To'],
        rows: hist.transfers.map((t) => [fmtDate(t.transfer_date), serial[t.asset_ref], t.from_office, t.to_office]) }] : []),
    ],
  })
  return (
    <>
      <div className="card no-print">
        <div className="row wrap gap" style={{ alignItems: 'flex-end' }}>
          <div className="field grow" style={{ margin: 0 }}><label htmlFor="or-o">Office</label>
            <select id="or-o" value={office} onChange={(e) => setOffice(e.target.value)}><option value="">— pick office —</option>{names.map((n) => <option key={n}>{n}</option>)}</select></div>
          <button className="btn primary" disabled={!office} onClick={() => window.print()}>Print / save PDF</button>
          <ImageButton className="btn c-wa" build={image} file={`assets_${office}`} disabled={!mine.length || !hist} />
        </div>
      </div>
      {office && (
        <div className="card">
          <h2 style={{ marginBottom: 2 }}>{office}: asset report</h2>
          <p className="muted small">{mine.length} assets · printed {fmtDate(todayIST())}</p>
          <div className="chips">{Object.entries(groups).sort(([a], [b]) => sortTxt(a, b)).map(([c, xs]) => <span key={c} className="chip"><b>{xs.length}</b> {c}</span>)}</div>
          {Object.entries(groups).sort(([a], [b]) => sortTxt(a, b)).map(([c, xs]) => (
            <div key={c} style={{ marginBottom: 14 }}>
              <div className="section-title">{c} ({xs.length})</div>
              <div className="table-wrap"><table>
                <thead><tr><th>Serial no</th><th>Make / Model</th><th>Branch</th><th>Installed</th><th>Status</th></tr></thead>
                <tbody>{xs.map((a) => (
                  <tr key={a.id}><td><Link to={`/it/assets/${a.id}`}>{a.serial_no || a.asset_code}</Link></td><td>{[a.make, a.model].filter(Boolean).join(' · ')}</td><td>{a.branch}</td><td>{fmtDate(a.install_date)}</td><td><StatusPill value={a.status} kind={kind(a.status)} /></td></tr>
                ))}</tbody>
              </table></div>
            </div>
          ))}
          {hist && hist.services.length > 0 && (<>
            <div className="section-title">Service history</div>
            <div className="table-wrap"><table>
              <thead><tr><th>Date</th><th>Serial no</th><th>Work done</th><th className="num">Total ₹</th></tr></thead>
              <tbody>{hist.services.sort((a, b) => sortTxt(b.service_date, a.service_date)).map((s, i) => <tr key={i}><td>{fmtDate(s.service_date)}</td><td>{serial[s.asset_ref]}</td><td>{s.description}</td><td className="num">{fmtNum(s.total)}</td></tr>)}</tbody>
            </table></div>
          </>)}
          {hist && hist.transfers.length > 0 && (<>
            <div className="section-title" style={{ marginTop: 14 }}>Transfers</div>
            <div className="table-wrap"><table>
              <thead><tr><th>Date</th><th>Serial no</th><th>From</th><th>To</th></tr></thead>
              <tbody>{hist.transfers.sort((a, b) => sortTxt(b.transfer_date, a.transfer_date)).map((t, i) => <tr key={i}><td>{fmtDate(t.transfer_date)}</td><td>{serial[t.asset_ref]}</td><td>{t.from_office}</td><td>{t.to_office}</td></tr>)}</tbody>
            </table></div>
          </>)}
        </div>
      )}
    </>
  )
}
export function OfficeAssetReport() {
  return <ItShell title="Office asset report">{(d, div) => <OfficeReport divisionId={d} division={div} />}</ItShell>
}

// ---- Product-wise: offices x categories ----
function ProductReport({ divisionId, division }) {
  const it = useIt(divisionId, ['offices', 'statuses', 'assets'])
  const [only, setOnly] = useState('')
  const [err, setErr] = useState(null)
  const offices = byId(it.offices)
  const akind = assetKinder(it.statuses)
  const rows = it.assets.filter((a) => !only || akind(a.status, officeOf(a, offices)) === only)
  const cats = [...new Set(rows.map((a) => a.category || 'Other'))].sort(sortTxt)
  const grid = {}
  rows.forEach((a) => { const o = officeOf(a, offices) || '(no office)'; (grid[o] ||= {})[a.category || 'Other'] = (grid[o][a.category || 'Other'] || 0) + 1 })
  const names = Object.keys(grid).sort(sortTxt)
  const colTotal = (c) => names.reduce((s, n) => s + (grid[n][c] || 0), 0)
  const rowTotal = (n) => cats.reduce((s, c) => s + (grid[n][c] || 0), 0)
  const doExport = () => writeWorkbook('Product_Wise_Report.xlsx', [{
    sheet: 'Product wise', rows: [['Office', ...cats, 'Total'], ...names.map((n) => [n, ...cats.map((c) => grid[n][c] || 0), rowTotal(n)]), ['Total', ...cats.map(colTotal), rows.length]],
  }]).catch((e) => setErr(errMsg(e)))
  // Categories go across in sets of 7, so the figures stay large enough to read on a phone.
  const image = () => {
    const sets = []
    for (let i = 0; i < cats.length; i += 7) sets.push(cats.slice(i, i + 7))
    return {
      title: 'Product Wise Asset Report', division: division?.name, sub: { '': 'All assets', working: 'Working only', faulty: 'Faulty only', stock: 'In stock only' }[only],
      blocks: sets.map((cs, i) => {
        const last = i === sets.length - 1
        return {
          title: sets.length > 1 ? `${cs[0]} to ${cs.at(-1)}` : 'Offices and assets', cols: ['Office', ...cs.map((c) => `#${c}`), ...(last ? ['#All assets'] : [])],
          rows: names.map((n) => [n, ...cs.map((c) => grid[n][c] || ''), ...(last ? [rowTotal(n)] : [])]),
          total: ['Total', ...cs.map(colTotal), ...(last ? [rows.length] : [])],
        }
      }),
    }
  }
  return (
    <div className="card">
      <div className="row wrap gap" style={{ marginBottom: 10 }}>
        <select value={only} onChange={(e) => setOnly(e.target.value)} aria-label="Which assets">
          <option value="">All assets</option><option value="working">Working only</option><option value="faulty">Faulty only</option><option value="stock">In stock only</option>
        </select>
        <button className="btn c-green" onClick={doExport}>Export to Excel</button>
        <ImageButton className="btn c-wa" build={image} file="product_wise_assets" disabled={!rows.length} />
        <span className="muted small" style={{ alignSelf: 'center' }}>{it.loaded ? `${rows.length} assets · ${names.length} offices` : 'Loading…'}</span>
      </div>
      {err && <div className="error">{err}</div>}
      <div className="table-wrap" style={{ maxHeight: '68vh' }}>
        <table>
          <thead><tr><th>Office</th>{cats.map((c) => <th key={c} className="num">{c}</th>)}<th className="num">Total</th></tr></thead>
          <tbody>{names.map((n) => <tr key={n}><td>{n}</td>{cats.map((c) => <td key={c} className="num">{grid[n][c] || ''}</td>)}<td className="num"><b>{rowTotal(n)}</b></td></tr>)}</tbody>
          {names.length > 0 && <tfoot><tr className="total-row"><td><b>Total</b></td>{cats.map((c) => <td key={c} className="num"><b>{colTotal(c)}</b></td>)}<td className="num"><b>{rows.length}</b></td></tr></tfoot>}
        </table>
      </div>
    </div>
  )
}
export function ProductWiseReport() {
  return <ItShell title="Product-wise report">{(d, div) => <ProductReport divisionId={d} division={div} />}</ItShell>
}

// ---- Service & refill cost for a date range, by office and by asset ----
function CostReport({ divisionId, division }) {
  const it = useIt(divisionId, ['offices', 'assets'])
  const [from, setFrom] = useState(finYearStart())
  const [to, setTo] = useState(todayIST())
  const [data, setData] = useState(null)
  const [err, setErr] = useState(null)
  useEffect(() => {
    setData(null)
    Promise.all([
      fetchAll(() => supabase.from('it_services').select('asset_ref, total').eq('division_id', divisionId).gte('service_date', from).lte('service_date', to).order('id')),
      fetchAll(() => supabase.from('it_refills').select('asset_ref, cost').eq('division_id', divisionId).gte('refill_date', from).lte('refill_date', to).order('id')),
    ]).then(([s, r]) => setData({ s, r })).catch((e) => setErr(errMsg(e)))
  }, [divisionId, from, to])
  const offices = byId(it.offices)
  const assets = byId(it.assets)
  const byOffice = {}
  const add = (ref, k, v) => {
    const a = assets[ref]
    const o = a ? officeOf(a, offices) || '(no office)' : '(deleted asset)'
    byOffice[o] ||= { svc: 0, refill: 0, n: 0 }
    byOffice[o][k] += Number(v || 0); byOffice[o].n++
  }
  data?.s.forEach((x) => add(x.asset_ref, 'svc', x.total))
  data?.r.forEach((x) => add(x.asset_ref, 'refill', x.cost))
  const list = Object.entries(byOffice).sort(([, a], [, b]) => b.svc + b.refill - a.svc - a.refill)
  const tot = list.reduce((t, [, v]) => ({ svc: t.svc + v.svc, refill: t.refill + v.refill }), { svc: 0, refill: 0 })
  const image = () => ({
    title: 'Service & Refill Cost', division: division?.name, sub: `${fmtDate(from)} to ${fmtDate(to)}`,
    blocks: [{ title: 'Office wise cost', cols: ['Office', '#Service ₹', '#Refill ₹', '#Total ₹'],
      rows: list.map(([o, v]) => [o, fmtNum(v.svc), fmtNum(v.refill), fmtNum(v.svc + v.refill)]), total: ['Total', fmtNum(tot.svc), fmtNum(tot.refill), fmtNum(tot.svc + tot.refill)] }],
  })
  return (
    <div className="card">
      <div className="row wrap gap" style={{ alignItems: 'flex-end', marginBottom: 10 }}>
        <div className="field" style={{ margin: 0 }}><label htmlFor="cr-f">From</label><input id="cr-f" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
        <div className="field" style={{ margin: 0 }}><label htmlFor="cr-t">To</label><input id="cr-t" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></div>
        <button className="btn c-green" disabled={!list.length} onClick={() => writeWorkbook('Service_Refill_Cost.xlsx', [{ sheet: 'Cost', rows: [['Office', 'Service ₹', 'Refill ₹', 'Total ₹'], ...list.map(([o, v]) => [o, v.svc, v.refill, v.svc + v.refill])] }]).catch((e) => setErr(errMsg(e)))}>Export to Excel</button>
        <ImageButton className="btn c-wa" build={image} file={`service_refill_cost_${from}_to_${to}`} disabled={!list.length} />
      </div>
      {err && <div className="error">{err}</div>}
      <div className="stats">
        <div className="stat amber"><div className="stat-label">Service cost</div><div className="stat-value">₹ {fmtNum(tot.svc, 0)}</div></div>
        <div className="stat violet"><div className="stat-label">Toner refill cost</div><div className="stat-value">₹ {fmtNum(tot.refill, 0)}</div></div>
        <div className="stat info"><div className="stat-label">Total</div><div className="stat-value">₹ {fmtNum(tot.svc + tot.refill, 0)}</div></div>
      </div>
      <div className="table-wrap" style={{ maxHeight: '60vh' }}>
        <table>
          <thead><tr><th>Office</th><th className="num">Service ₹</th><th className="num">Refill ₹</th><th className="num">Total ₹</th></tr></thead>
          <tbody>
            {list.map(([o, v]) => <tr key={o}><td>{o}</td><td className="num">{fmtNum(v.svc)}</td><td className="num">{fmtNum(v.refill)}</td><td className="num"><b>{fmtNum(v.svc + v.refill)}</b></td></tr>)}
            {data && !list.length && <tr><td colSpan={4} className="muted center-text">No service or refill in these dates.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  )
}
export function CostReportPage() {
  return <ItShell title="Service & refill cost">{(d, div) => <CostReport divisionId={d} division={div} />}</ItShell>
}
