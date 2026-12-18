import { useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { writeWorkbook } from '../../excel'
import { fmtDate, errMsg } from '../../utils'
import ItShell from './ItShell'
import { useCanEdit } from '../../auth'
import { useIt, byId, officeOf, assetKinder, StatusPill, STATUS_KINDS } from './data'

const uniq = (xs) => [...new Set(xs.filter(Boolean))].sort((a, b) => a.localeCompare(b))

export function Register({ divisionId, fixedKind, title = 'Asset register' }) {
  const canEdit = useCanEdit()
  const nav = useNavigate()
  const [sp, setSp] = useSearchParams()
  const it = useIt(divisionId, ['offices', 'statuses', 'assets'])
  const [err, setErr] = useState(null)
  const f = { q: sp.get('q') || '', office: sp.get('office') || '', category: sp.get('category') || '', status: sp.get('status') || '', kind: fixedKind || sp.get('kind') || '' }
  const set = (k) => (e) => { const n = new URLSearchParams(sp); e.target.value ? n.set(k, e.target.value) : n.delete(k); setSp(n, { replace: true }) }

  const offices = byId(it.offices)
  const kind = assetKinder(it.statuses)
  const rows = useMemo(() => it.assets.map((a) => { const officeName = officeOf(a, offices); return { ...a, officeName, kind: kind(a.status, officeName) } }), [it.assets, it.offices, it.statuses])
  const shown = rows.filter((a) => (!f.office || a.officeName === f.office) && (!f.category || a.category === f.category) &&
    (!f.status || a.status === f.status) && (!f.kind || a.kind === f.kind) &&
    (!f.q || [a.serial_no, a.asset_code, a.officeName, a.make, a.model, a.category, a.branch].join(' ').toLowerCase().includes(f.q.toLowerCase())))

  const doExport = () => writeWorkbook('IT_Assets.xlsx', [{
    sheet: 'Assets',
    rows: [['Asset ID', 'Office', 'Category', 'Branch', 'Make', 'Model', 'Serial no', 'Status', 'Cost', 'Date of supply', 'Date of installation', 'Warranty', 'AMC', 'Remarks'],
      ...shown.map((a) => [a.asset_code, a.officeName, a.category, a.branch, a.make, a.model, a.serial_no, a.status, Number(a.cost) || 0, fmtDate(a.supply_date), fmtDate(a.install_date), a.warranty_period, a.amc, a.remarks])],
  }]).catch((e) => setErr(errMsg(e)))

  return (
    <div className="card">
      <div className="row between wrap gap" style={{ marginBottom: 10 }}>
        <h3 style={{ margin: 0 }}>{title}</h3>
        <div className="row wrap gap">
          {canEdit && <Link to="/it/assets/new" className="btn primary">+ Add asset</Link>}
          <button className="btn c-green" onClick={doExport}>Export to Excel</button>
        </div>
      </div>
      <div className="grid4">
        <div className="field span2"><label htmlFor="aq">Search</label><input id="aq" value={f.q} onChange={set('q')} placeholder="Serial no, office, make, model…" /></div>
        <div className="field"><label htmlFor="ao">Office</label><select id="ao" value={f.office} onChange={set('office')}><option value="">All offices</option>{uniq(rows.map((r) => r.officeName)).map((o) => <option key={o}>{o}</option>)}</select></div>
        <div className="field"><label htmlFor="ac">Category</label><select id="ac" value={f.category} onChange={set('category')}><option value="">All categories</option>{uniq(rows.map((r) => r.category)).map((o) => <option key={o}>{o}</option>)}</select></div>
        <div className="field"><label htmlFor="as">Status</label><select id="as" value={f.status} onChange={set('status')}><option value="">All statuses</option>{uniq(rows.map((r) => r.status)).map((o) => <option key={o}>{o}</option>)}</select></div>
        {!fixedKind && <div className="field"><label htmlFor="ak">Condition</label><select id="ak" value={f.kind} onChange={set('kind')}><option value="">Any</option>{STATUS_KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>}
      </div>
      {(err || it.error) && <div className="error">{err || errMsg(it.error)}</div>}
      <p className="muted small" style={{ margin: '4px 0 8px' }}>{it.loaded ? `${shown.length} of ${rows.length} assets` : 'Loading…'} · tap a row to open the asset</p>
      <div className="table-wrap" style={{ maxHeight: '64vh' }}>
        <table>
          <thead><tr><th>Serial no</th><th>Category</th><th>Make / Model</th><th>Office</th><th>Branch</th><th>Status</th></tr></thead>
          <tbody>
            {shown.slice(0, 1000).map((a) => (
              <tr key={a.id} className="it-row-link" onClick={() => nav(`/it/assets/${a.id}`)}>
                <td><Link to={`/it/assets/${a.id}`} onClick={(e) => e.stopPropagation()}>{a.serial_no || a.asset_code}</Link></td>
                <td>{a.category}</td>
                <td>{[a.make, a.model].filter(Boolean).join(' · ')}</td>
                <td>{a.officeName}</td>
                <td>{a.branch}</td>
                <td><StatusPill value={a.status} kind={a.kind} /></td>
              </tr>
            ))}
            {it.loaded && !shown.length && <tr><td colSpan={6} className="muted center-text">No assets match. {rows.length ? 'Clear a filter.' : 'Add one, or import from AppSheet (Master setup › Import).'}</td></tr>}
          </tbody>
        </table>
      </div>
      {shown.length > 1000 && <p className="muted small">Showing the first 1000. Use search or filters to narrow it down, or export all.</p>}
    </div>
  )
}

export default function Assets() {
  return <ItShell title="Asset register">{(divisionId) => <Register divisionId={divisionId} />}</ItShell>
}

export function InStock() {
  return <ItShell title="In stock / spares">{(divisionId) => <Register divisionId={divisionId} fixedKind="stock" title="In stock / spares" />}</ItShell>
}
