import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { supabase } from '../../supabase'
import { useAuth } from '../../auth'
import { errMsg } from '../../utils'
import ItShell from './ItShell'
import { useIt, CPU_FIELDS, makeAssetCode, touchOffice } from './data'

const EMPTY = {
  office_ref: '', category: '', branch: '', make: '', model: '', serial_no: '', processor: '', ram: '', hard_disk: '', os: '',
  mac_address: '', ip_config: '', status: '', cost: '', supply_date: '', install_date: '', warranty_period: '', amc: '',
  specification: '', repair_replacement: '', remarks: '',
}
export const isCpu = (cat) => /cpu|desktop|computer|pc\b|laptop|server/i.test(cat || '')

function Form({ divisionId, id }) {
  const nav = useNavigate()
  const { profile } = useAuth()
  const it = useIt(divisionId, ['offices', 'categories', 'statuses'])
  const [r, setR] = useState(id ? null : EMPTY)
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!id) return
    supabase.from('it_assets').select('*').eq('id', id).single().then(({ data, error }) => {
      if (error) return setErr(errMsg(error))
      setR(Object.fromEntries(Object.keys({ ...EMPTY, office_name: '', asset_code: '' }).map((k) => [k, data[k] ?? ''])))
    })
  }, [id])

  if (!r) return <p className="muted">{err || 'Loading…'}</p>
  const set = (k) => (e) => setR({ ...r, [k]: e.target.value })
  const field = (k, label, props = {}) => (
    <div className="field" key={k}>
      <label htmlFor={`f-${k}`}>{label}</label>
      <input id={`f-${k}`} value={r[k] ?? ''} onChange={set(k)} {...props} />
    </div>
  )

  const save = async (e) => {
    e.preventDefault()
    setErr(null)
    if (!r.office_ref && !r.office_name) return setErr('Pick the office')
    if (!r.category.trim()) return setErr('Pick the category')
    if (!r.serial_no.trim()) return setErr('Enter the serial number')
    setBusy(true)
    try {
      const { data: dup } = await supabase.from('it_assets').select('id, asset_code').eq('division_id', divisionId).ilike('serial_no', r.serial_no.trim()).limit(5)
      const others = (dup || []).filter((d) => d.id !== id)
      if (others.length && !window.confirm(`Serial no ${r.serial_no} is already on record (${others[0].asset_code}). Save anyway?`)) { setBusy(false); return }
      const office = it.offices.find((o) => o.id === r.office_ref)
      const payload = {
        ...Object.fromEntries(Object.keys(EMPTY).map((k) => [k, typeof r[k] === 'string' ? r[k].trim() : r[k]])),
        office_ref: r.office_ref || null, office_name: office ? office.office_name : r.office_name || '',
        cost: Number(String(r.cost).replace(/,/g, '')) || 0, supply_date: r.supply_date || null, install_date: r.install_date || null,
        updated_by: profile.full_name || profile.mobile || '',
      }
      let res
      if (id) res = await supabase.from('it_assets').update(payload).eq('id', id).select('id').single()
      else {
        let code = makeAssetCode(payload)
        if (others.some((o) => o.asset_code === code)) code = `${code}-${Date.now().toString(36).slice(-4).toUpperCase()}`
        res = await supabase.from('it_assets').insert({ ...payload, asset_code: code, division_id: divisionId }).select('id').single()
      }
      if (res.error) throw res.error
      await touchOffice(divisionId, payload.office_name, payload.office_ref)
      nav(`/it/assets/${res.data.id}`, { replace: true })
    } catch (e2) { setErr(errMsg(e2)); setBusy(false) }
  }

  const cats = it.categories.map((c) => c.name)
  const sts = it.statuses.map((s) => s.name)
  return (
    <form className="card" onSubmit={save} style={{ maxWidth: 980 }}>
      <h3>{id ? `Edit asset ${r.asset_code}` : 'Add asset'}</h3>
      <div className="section-title">Where and what</div>
      <div className="grid4">
        <div className="field span2">
          <label htmlFor="f-office">Office *</label>
          <select id="f-office" value={r.office_ref} onChange={set('office_ref')}>
            <option value="">{r.office_name ? `${r.office_name} (not linked)` : '— pick office —'}</option>
            {it.offices.filter((o) => o.active !== false).map((o) => <option key={o.id} value={o.id}>{o.office_name}{o.office_type ? ` (${o.office_type})` : ''}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="f-category">Category *</label>
          <input id="f-category" list="it-cats" value={r.category} onChange={set('category')} placeholder="CPU, Printer, UPS…" />
          <datalist id="it-cats">{cats.map((c) => <option key={c} value={c} />)}</datalist>
        </div>
        {field('branch', 'Branch', { placeholder: 'Office, Aadhaar, Stock, Server…' })}
        {field('make', 'Make')}
        {field('model', 'Model')}
        {field('serial_no', 'Serial number *')}
        <div className="field">
          <label htmlFor="f-status">Status</label>
          <input id="f-status" list="it-sts" value={r.status} onChange={set('status')} placeholder="Working…" />
          <datalist id="it-sts">{sts.map((c) => <option key={c} value={c} />)}</datalist>
        </div>
      </div>

      {isCpu(r.category) && (
        <>
          <div className="section-title">Computer details</div>
          <div className="grid4">{CPU_FIELDS.map(([k, l]) => field(k, l))}</div>
        </>
      )}

      <div className="section-title">Purchase and warranty</div>
      <div className="grid4">
        {field('cost', 'Cost of purchase (₹)', { inputMode: 'decimal' })}
        {field('supply_date', 'Date of supply', { type: 'date' })}
        {field('install_date', 'Date of installation', { type: 'date' })}
        {field('warranty_period', 'Warranty period', { placeholder: 'e.g. 3 years' })}
        {field('amc', 'AMC')}
        <div className="field">
          <label htmlFor="f-rr">Repair / replacement</label>
          <select id="f-rr" value={r.repair_replacement} onChange={set('repair_replacement')}>
            <option value="">—</option><option>Available</option><option>Not_Available</option>
          </select>
        </div>
        <div className="field span2">{/* specification */}
          <label htmlFor="f-spec">Specification</label>
          <input id="f-spec" value={r.specification} onChange={set('specification')} />
        </div>
        <div className="field span-all">
          <label htmlFor="f-rem">Remarks</label>
          <textarea id="f-rem" rows={3} value={r.remarks} onChange={set('remarks')} />
        </div>
      </div>
      {err && <div className="error">{err}</div>}
      <div className="row gap">
        <button className="btn primary" disabled={busy}>{busy ? 'Saving…' : id ? 'Save changes' : 'Save asset'}</button>
        <button type="button" className="btn" onClick={() => nav(-1)}>Cancel</button>
      </div>
    </form>
  )
}

export default function AssetForm() {
  const { id } = useParams()
  return <ItShell title={id ? 'Edit asset' : 'Add asset'}>{(divisionId) => <Form divisionId={divisionId} id={id} />}</ItShell>
}
