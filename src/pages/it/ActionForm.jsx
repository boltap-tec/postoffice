import { useState } from 'react'
import { supabase } from '../../supabase'
import { useAuth } from '../../auth'
import { errMsg, todayIST, fmtNum } from '../../utils'
import { assetLabel, touchOffice } from './data'

// The four things you do to an asset. Each writes a history row; transfer and status also update the asset.
export const ACTIONS = {
  transfer: { title: 'Transfer asset', icon: 'swap', tone: 'teal', table: 'it_transfers', dateKey: 'transfer_date' },
  status: { title: 'Change working status', icon: 'check', tone: 'green', table: 'it_status_changes', dateKey: 'change_date' },
  service: { title: 'Service entry', icon: 'wrench', tone: 'amber', table: 'it_services', dateKey: 'service_date' },
  refill: { title: 'Toner refill', icon: 'printer', tone: 'violet', table: 'it_refills', dateKey: 'refill_date' },
}

/* asset: it_assets row (with officeName); offices: list; statuses: list; history: { services, refills } for running totals */
export default function ActionForm({ action, asset, offices, statuses, history = {}, divisionId, onDone, onCancel }) {
  const { profile } = useAuth()
  const by = profile.full_name || profile.mobile || ''
  const a = ACTIONS[action]
  const [r, setR] = useState({ date: todayIST(), to_office_ref: '', status_to: '', description: '', spare_cost: '', service_cost: '', cost: '', pages: '', remarks: '' })
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => setR({ ...r, [k]: e.target.value })
  const num = (v) => Number(String(v || '').replace(/,/g, '')) || 0

  const last = (rows, key) => (rows || []).slice().sort((x, y) => String(y[key]).localeCompare(String(x[key])))[0]
  const lastSvc = last(history.services, 'service_date')
  const lastRefill = last(history.refills, 'refill_date')
  const svcTotal = (history.services || []).reduce((s, x) => s + Number(x.total || 0), 0)
  const refillTotal = (history.refills || []).reduce((s, x) => s + Number(x.cost || 0), 0)

  const save = async (e) => {
    e.preventDefault()
    setErr(null)
    const base = { division_id: divisionId, asset_ref: asset.id, [a.dateKey]: r.date, entered_by: by }
    let row, assetUpdate = null
    if (action === 'transfer') {
      const to = offices.find((o) => o.id === r.to_office_ref)
      if (!to) return setErr('Pick the office it is going to')
      if (to.id === asset.office_ref) return setErr('It is already at that office')
      row = { ...base, from_office: asset.officeName || '', to_office_ref: to.id, to_office: to.office_name, remarks: r.remarks.trim() }
      assetUpdate = { office_ref: to.id, office_name: to.office_name, updated_by: by }
    } else if (action === 'status') {
      if (!r.status_to.trim()) return setErr('Pick the new status')
      if (r.status_to.trim().toLowerCase() === String(asset.status || '').toLowerCase()) return setErr('That is already its status')
      row = { ...base, status_from: asset.status || '', status_to: r.status_to.trim(), remarks: r.remarks.trim() }
      assetUpdate = { status: r.status_to.trim(), updated_by: by }
    } else if (action === 'service') {
      if (!r.description.trim()) return setErr('Describe the work done')
      row = { ...base, description: r.description.trim(), spare_cost: num(r.spare_cost), service_cost: num(r.service_cost) }
    } else {
      row = { ...base, description: r.description.trim(), cost: num(r.cost), pages: Math.round(num(r.pages)) }
    }
    setBusy(true)
    try {
      const { error } = await supabase.from(a.table).insert(row)
      if (error) throw error
      if (assetUpdate) {
        const { error: e2 } = await supabase.from('it_assets').update(assetUpdate).eq('id', asset.id)
        if (e2) throw e2
        await touchOffice(divisionId, asset.officeName, asset.office_ref)
        if (action === 'transfer') await touchOffice(divisionId, assetUpdate.office_name, assetUpdate.office_ref)
      }
      onDone(`${a.title}: saved`)
    } catch (e3) { setErr(errMsg(e3)); setBusy(false) }
  }

  return (
    <div className="modal-bg" onClick={onCancel}>
      <form className="card modal wide-modal" style={{ maxWidth: 620 }} onClick={(e) => e.stopPropagation()} onSubmit={save}>
        <h3>{a.title}</h3>
        <p className="muted small" style={{ marginTop: -6 }}>{assetLabel(asset)}<br />At <b>{asset.officeName || '—'}</b> · Status <b>{asset.status || '—'}</b></p>
        <div className="grid2">
          <div className="field"><label htmlFor="af-date">Date</label><input id="af-date" type="date" value={r.date} max={todayIST()} onChange={set('date')} /></div>
          {action === 'transfer' && (
            <div className="field"><label htmlFor="af-to">To office *</label>
              <select id="af-to" value={r.to_office_ref} onChange={set('to_office_ref')}>
                <option value="">— pick office —</option>
                {offices.filter((o) => o.id !== asset.office_ref && o.active !== false).map((o) => <option key={o.id} value={o.id}>{o.office_name}</option>)}
              </select></div>
          )}
          {action === 'status' && (
            <div className="field"><label htmlFor="af-st">New status *</label>
              <input id="af-st" list="af-sts" value={r.status_to} onChange={set('status_to')} />
              <datalist id="af-sts">{statuses.filter((s) => s.name !== asset.status).map((s) => <option key={s.id} value={s.name} />)}</datalist></div>
          )}
          {action === 'service' && <>
            <div className="field"><label htmlFor="af-sp">Spare cost (₹)</label><input id="af-sp" inputMode="decimal" value={r.spare_cost} onChange={set('spare_cost')} /></div>
            <div className="field"><label htmlFor="af-sv">Service cost (₹)</label><input id="af-sv" inputMode="decimal" value={r.service_cost} onChange={set('service_cost')} /></div>
            <div className="field"><label>Total</label><input readOnly value={`₹ ${fmtNum(num(r.spare_cost) + num(r.service_cost))}`} /></div>
          </>}
          {action === 'refill' && <>
            <div className="field"><label htmlFor="af-c">Refill cost (₹)</label><input id="af-c" inputMode="decimal" value={r.cost} onChange={set('cost')} /></div>
            <div className="field"><label htmlFor="af-p">Pages taken since last refill</label><input id="af-p" inputMode="numeric" value={r.pages} onChange={set('pages')} /></div>
          </>}
          {(action === 'service' || action === 'refill') && (
            <div className="field span-all"><label htmlFor="af-d">{action === 'service' ? 'Work done *' : 'Description'}</label><textarea id="af-d" rows={3} value={r.description} onChange={set('description')} /></div>
          )}
          {(action === 'transfer' || action === 'status') && (
            <div className="field span-all"><label htmlFor="af-r">Remarks</label><input id="af-r" value={r.remarks} onChange={set('remarks')} placeholder="Reason" /></div>
          )}
        </div>
        {action === 'service' && <p className="note small">Last service: {lastSvc ? `${lastSvc.service_date} · ₹ ${fmtNum(lastSvc.total)}` : 'none'} · Total so far: ₹ {fmtNum(svcTotal)}</p>}
        {action === 'refill' && <p className="note small">Last refill: {lastRefill ? `${lastRefill.refill_date} · ₹ ${fmtNum(lastRefill.cost)}` : 'none'} · Total so far: ₹ {fmtNum(refillTotal)}</p>}
        {action === 'transfer' && <p className="muted small">Saving also moves the asset to the new office in the register.</p>}
        {err && <div className="error">{err}</div>}
        <div className="row gap">
          <button className="btn primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
          <button type="button" className="btn" onClick={onCancel}>Cancel</button>
        </div>
      </form>
    </div>
  )
}
