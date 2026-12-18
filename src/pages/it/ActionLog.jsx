import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { supabase } from '../../supabase'
import { fetchAll, errMsg, fmtDate, fmtNum } from '../../utils'
import { writeWorkbook } from '../../excel'
import Toast from '../../components/Toast'
import ItShell from './ItShell'
import { useCanEdit } from '../../auth'
import ActionForm, { ACTIONS } from './ActionForm'
import { useIt, byId, officeOf, assetLabel } from './data'

const ASSET = 'it_assets(id, asset_code, serial_no, category, make, model, office_ref, office_name, status)'

// Columns per log: [header, value(row), isNumber]
const COLS = {
  transfer: [['From', (r) => r.from_office], ['To', (r) => r.to_office], ['Remarks', (r) => r.remarks]],
  status: [['From', (r) => r.status_from], ['To', (r) => r.status_to], ['Remarks', (r) => r.remarks]],
  service: [['Work done', (r) => r.description], ['Spare ₹', (r) => Number(r.spare_cost), true], ['Service ₹', (r) => Number(r.service_cost), true], ['Total ₹', (r) => Number(r.total), true]],
  refill: [['Description', (r) => r.description], ['Pages', (r) => r.pages, true], ['Cost ₹', (r) => Number(r.cost), true]],
}

function AssetPicker({ assets, onPick, onCancel }) {
  const [q, setQ] = useState('')
  const hits = q.trim().length < 2 ? [] : assets.filter((a) => [a.serial_no, a.asset_code, a.officeName, a.make, a.model].join(' ').toLowerCase().includes(q.trim().toLowerCase())).slice(0, 30)
  return (
    <div className="modal-bg" onClick={onCancel}>
      <div className="card modal wide-modal" style={{ maxWidth: 620 }} onClick={(e) => e.stopPropagation()}>
        <h3>Which asset?</h3>
        <div className="field"><label htmlFor="ap-q">Serial no, office, make or model</label><input id="ap-q" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type at least 2 letters" /></div>
        <div className="office-list" style={{ maxHeight: '50vh', overflow: 'auto' }}>
          {hits.map((a) => (
            <button key={a.id} type="button" className="btn" style={{ width: '100%', justifyContent: 'flex-start', textAlign: 'left', marginBottom: 6, height: 'auto', padding: '8px 12px' }} onClick={() => onPick(a)}>
              <span><b>{a.serial_no || a.asset_code}</b> · {[a.category, a.make, a.model].filter(Boolean).join(' · ')}<br /><span className="muted small">{a.officeName} · {a.status || 'no status'}</span></span>
            </button>
          ))}
          {q.trim().length >= 2 && !hits.length && <p className="muted">No asset found.</p>}
        </div>
        <button className="btn" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  )
}

function Log({ divisionId, action }) {
  const cfg = ACTIONS[action]
  const canEdit = useCanEdit()
  const [sp, setSp] = useSearchParams()
  const it = useIt(divisionId, ['offices', 'statuses', 'assets'])
  const [rows, setRows] = useState(null)
  const [q, setQ] = useState('')
  const [picking, setPicking] = useState(canEdit && sp.get('new') === '1')
  const [asset, setAsset] = useState(null)
  const [hist, setHist] = useState({})
  const [toast, setToast] = useState(null)
  const fail = (e) => setToast({ type: 'err', text: errMsg(e) })
  const offices = byId(it.offices)
  const assets = useMemo(() => it.assets.map((a) => ({ ...a, officeName: officeOf(a, offices) })), [it.assets, it.offices])

  const load = useCallback(async () => {
    try {
      setRows(await fetchAll(() => supabase.from(cfg.table).select(`*, ${ASSET}`).eq('division_id', divisionId).order(cfg.dateKey, { ascending: false }).order('id')))
    } catch (e) { fail(e) }
  }, [divisionId, action])
  useEffect(() => { load() }, [load])

  const pick = async (a) => {
    setPicking(false)
    if (sp.get('new')) { const n = new URLSearchParams(sp); n.delete('new'); setSp(n, { replace: true }) }
    if (action === 'service' || action === 'refill') {
      const [s, r] = await Promise.all([
        supabase.from('it_services').select('service_date, total').eq('asset_ref', a.id),
        supabase.from('it_refills').select('refill_date, cost').eq('asset_ref', a.id),
      ])
      setHist({ services: s.data || [], refills: r.data || [] })
    } else setHist({})
    setAsset(a)
  }

  const remove = async (r) => {
    if (!window.confirm('Delete this entry? The asset itself is not changed.')) return
    const { error } = await supabase.from(cfg.table).delete().eq('id', r.id)
    if (error) return fail(error)
    load()
  }

  const cols = COLS[action]
  const shown = (rows || []).filter((r) => !q || [r.it_assets?.serial_no, r.it_assets?.asset_code, r.it_assets?.office_name, ...cols.map(([, f]) => f(r))].join(' ').toLowerCase().includes(q.toLowerCase()))
  const sums = cols.map(([, f, isNum]) => (isNum ? shown.reduce((s, r) => s + (Number(f(r)) || 0), 0) : null))
  const doExport = () => writeWorkbook(`${cfg.title.replace(/\W+/g, '_')}.xlsx`, [{
    sheet: cfg.title.slice(0, 30),
    rows: [['Date', 'Serial no', 'Asset', ...cols.map(([h]) => h)], ...shown.map((r) => [fmtDate(r[cfg.dateKey]), r.it_assets?.serial_no || '', r.it_assets ? assetLabel(r.it_assets) : '', ...cols.map(([, f]) => f(r) ?? '')])],
  }]).catch(fail)

  return (
    <div className="card">
      <div className="row wrap gap">
        {canEdit && <button className="btn primary" onClick={() => setPicking(true)}>+ New {cfg.title.toLowerCase()}</button>}
        <input className="grow" placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search" />
        <button className="btn c-green" onClick={doExport}>Export</button>
        <span className="muted small" style={{ alignSelf: 'center' }}>{shown.length} entries</span>
      </div>
      <div className="table-wrap" style={{ marginTop: 10, maxHeight: '66vh' }}>
        {!rows ? <p className="muted center-text">Loading…</p> : (
          <table>
            <thead><tr><th>Date</th><th>Asset</th>{cols.map(([h, , n]) => <th key={h} className={n ? 'num' : ''}>{h}</th>)}<th></th></tr></thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.id}>
                  <td className="nowrap">{fmtDate(r[cfg.dateKey])}</td>
                  <td>{r.it_assets ? <Link to={`/it/assets/${r.asset_ref}`}>{r.it_assets.serial_no || r.it_assets.asset_code}</Link> : '—'}<div className="muted small">{r.it_assets ? [r.it_assets.category, r.it_assets.make].filter(Boolean).join(' · ') : ''}</div></td>
                  {cols.map(([h, f, n]) => <td key={h} className={n ? 'num' : ''}>{n ? (h === 'Pages' ? f(r) : fmtNum(f(r))) : f(r)}</td>)}
                  <td className="right">{canEdit && <button className="btn sm danger" onClick={() => remove(r)}>Delete</button>}</td>
                </tr>
              ))}
              {!shown.length && <tr><td colSpan={cols.length + 3} className="muted center-text">Nothing recorded yet.</td></tr>}
            </tbody>
            {shown.length > 0 && sums.some((s) => s !== null) && (
              <tfoot><tr className="total-row"><td colSpan={2}><b>Total</b></td>{sums.map((s, i) => <td key={i} className="num"><b>{s === null ? '' : cols[i][0] === 'Pages' ? s : fmtNum(s)}</b></td>)}<td></td></tr></tfoot>
            )}
          </table>
        )}
      </div>
      {picking && <AssetPicker assets={assets} onPick={pick} onCancel={() => setPicking(false)} />}
      {asset && (
        <ActionForm action={action} asset={asset} offices={it.offices} statuses={it.statuses} history={hist} divisionId={divisionId}
          onCancel={() => setAsset(null)} onDone={(text) => { setAsset(null); setToast({ text }); load(); it.reload() }} />
      )}
      <Toast msg={toast} onClose={() => setToast(null)} />
    </div>
  )
}

const page = (action, title) => function ActionLogPage() {
  return <ItShell title={title}>{(divisionId) => <Log divisionId={divisionId} action={action} />}</ItShell>
}
export const Transfers = page('transfer', 'Transfers')
export const StatusChanges = page('status', 'Status changes')
export const Services = page('service', 'Service entries')
export const Refills = page('refill', 'Toner refills')
