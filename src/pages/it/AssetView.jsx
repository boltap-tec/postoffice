import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { supabase } from '../../supabase'
import { errMsg, fmtDate, fmtNum, fmtTime } from '../../utils'
import Icon from '../../components/Icon'
import Toast from '../../components/Toast'
import ItShell from './ItShell'
import { useCanEdit } from '../../auth'
import ActionForm, { ACTIONS } from './ActionForm'
import { useIt, byId, officeOf, statusKinds, StatusPill, CPU_FIELDS } from './data'
import { isCpu } from './AssetForm'

function View({ divisionId, id }) {
  const canEdit = useCanEdit()
  const nav = useNavigate()
  const it = useIt(divisionId, ['offices', 'statuses'])
  const [a, setA] = useState(null)
  const [h, setH] = useState({ services: [], refills: [], transfers: [], statuses: [] })
  const [err, setErr] = useState(null)
  const [action, setAction] = useState(null)
  const [toast, setToast] = useState(null)

  const load = useCallback(async () => {
    const pick = (t, d) => supabase.from(t).select('*').eq('asset_ref', id).order(d, { ascending: false })
    const [ar, s, r, t, c] = await Promise.all([
      supabase.from('it_assets').select('*').eq('id', id).single(),
      pick('it_services', 'service_date'), pick('it_refills', 'refill_date'), pick('it_transfers', 'transfer_date'), pick('it_status_changes', 'change_date'),
    ])
    const e = ar.error || s.error || r.error || t.error || c.error
    if (e) return setErr(errMsg(e))
    setA(ar.data); setH({ services: s.data, refills: r.data, transfers: t.data, statuses: c.data })
  }, [id])
  useEffect(() => { load() }, [load])

  if (err) return <div className="error">{err}</div>
  if (!a || !it.loaded) return <p className="muted">Loading…</p>
  const asset = { ...a, officeName: officeOf(a, byId(it.offices)) }
  const kind = statusKinds(it.statuses)(a.status)
  const svcTotal = h.services.reduce((s, x) => s + Number(x.total || 0), 0)
  const refillTotal = h.refills.reduce((s, x) => s + Number(x.cost || 0), 0)

  const events = [
    ...h.services.map((x) => ({ d: x.service_date, icon: 'wrench', tone: 'amber', title: `Service · ₹ ${fmtNum(x.total)}`, text: x.description, by: x.entered_by })),
    ...h.refills.map((x) => ({ d: x.refill_date, icon: 'printer', tone: 'violet', title: `Toner refill · ₹ ${fmtNum(x.cost)}${x.pages ? ` · ${x.pages} pages` : ''}`, text: x.description, by: x.entered_by })),
    ...h.transfers.map((x) => ({ d: x.transfer_date, icon: 'swap', tone: 'teal', title: `Moved ${x.from_office || '?'} → ${x.to_office || '?'}`, text: x.remarks, by: x.entered_by })),
    ...h.statuses.map((x) => ({ d: x.change_date, icon: 'check', tone: 'green', title: `Status ${x.status_from || '—'} → ${x.status_to}`, text: x.remarks, by: x.entered_by })),
    ...(a.install_date ? [{ d: a.install_date, icon: 'plus', tone: 'blue', title: 'Installed', text: '' }] : []),
    ...(a.supply_date ? [{ d: a.supply_date, icon: 'truck', tone: 'blue', title: `Supplied${Number(a.cost) ? ` · ₹ ${fmtNum(a.cost)}` : ''}`, text: '' }] : []),
  ].sort((x, y) => String(y.d).localeCompare(String(x.d)))

  const remove = async () => {
    if (!window.confirm(`Delete asset ${a.asset_code} and all its service, refill, transfer and status history?\n\nThis cannot be undone.`)) return
    const { error } = await supabase.from('it_assets').delete().eq('id', id)
    if (error) return setToast({ type: 'err', text: errMsg(error) })
    nav('/it/assets', { replace: true })
  }

  const dl = [
    ['Office', asset.officeName], ['Category', a.category], ['Branch', a.branch], ['Make', a.make], ['Model', a.model], ['Serial no', a.serial_no],
    ...(isCpu(a.category) ? CPU_FIELDS.map(([k, l]) => [l, a[k]]) : []),
    ['Cost of purchase', Number(a.cost) ? `₹ ${fmtNum(a.cost)}` : ''], ['Date of supply', fmtDate(a.supply_date)], ['Date of installation', fmtDate(a.install_date)],
    ['Warranty', a.warranty_period], ['AMC', a.amc], ['Repair / replacement', a.repair_replacement], ['Specification', a.specification],
    ['Service cost to date', `₹ ${fmtNum(svcTotal)}`], ['Refill cost to date', `₹ ${fmtNum(refillTotal)}`],
  ]

  return (
    <>
      <div className="card">
        <div className="row between wrap gap">
          <div>
            <div className="muted small">{a.asset_code}</div>
            <h2 style={{ margin: '2px 0 6px' }}>{[a.category, a.make, a.model].filter(Boolean).join(' · ') || a.asset_code}</h2>
            <StatusPill value={a.status} kind={kind} />
          </div>
          <div className="it-actions no-print">
            {canEdit && <Link className="btn" to={`/it/assets/${id}/edit`}>Edit</Link>}
            <button className="btn c-violet" onClick={() => window.print()}>History sheet (print / PDF)</button>
          </div>
        </div>
        {canEdit && <div className="it-actions no-print" style={{ marginTop: 14 }}>
          {Object.entries(ACTIONS).map(([k, x]) => (
            <button key={k} className={`it-qa tone-${x.tone}-v`} style={{ minHeight: 48, padding: '6px 12px' }} onClick={() => setAction(k)}>
              <span className="it-badge" style={{ width: 32, height: 32 }}><Icon name={x.icon} size={17} /></span>{x.title}
            </button>
          ))}
        </div>}
      </div>

      <div className="card">
        <h3>Details</h3>
        <dl className="it-dl">{dl.filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        {a.remarks && <p style={{ marginBottom: 0 }}><b>Remarks:</b> {a.remarks}</p>}
        <p className="muted small" style={{ marginBottom: 0 }}>Last changed {fmtTime(a.updated_at)}{a.updated_by ? ` by ${a.updated_by}` : ''}</p>
      </div>

      <div className="card">
        <h3>History</h3>
        {events.length ? (
          <ul className="it-timeline">
            {events.map((ev, i) => (
              <li key={i} className={`tone-${ev.tone}-v`}>
                <span className="it-tl-dot"><Icon name={ev.icon} size={17} /></span>
                <div style={{ minWidth: 0 }}>
                  <b>{ev.title}</b> <span className="muted small">· {fmtDate(ev.d)}{ev.by ? ` · ${ev.by}` : ''}</span>
                  {ev.text && <div className="small" style={{ overflowWrap: 'anywhere' }}>{ev.text}</div>}
                </div>
              </li>
            ))}
          </ul>
        ) : <p className="muted">No history yet.</p>}
      </div>

      {canEdit && <div className="no-print" style={{ textAlign: 'right' }}><button className="btn sm danger" onClick={remove}>Delete asset</button></div>}

      {action && (
        <ActionForm action={action} asset={asset} offices={it.offices} statuses={it.statuses} history={h} divisionId={divisionId}
          onCancel={() => setAction(null)} onDone={(text) => { setAction(null); setToast({ text }); load() }} />
      )}
      <Toast msg={toast} onClose={() => setToast(null)} />
    </>
  )
}

export default function AssetView() {
  const { id } = useParams()
  return <ItShell title="Asset">{(divisionId) => <View divisionId={divisionId} id={id} />}</ItShell>
}
