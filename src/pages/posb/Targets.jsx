import { useMemo, useState } from 'react'
import { supabase } from '../../supabase'
import { useCanEdit } from '../../auth'
import { todayIST, finYear } from '../../utils'
import { readWorkbook, writeWorkbook, pick } from '../../excel'
import { monthName } from '../../booking'
import { typeOf, shortSub, subsOf } from '../../posb'
import { posbErr } from './parts'

const COLS = ['Office_Apt_ID', 'Office_Name', 'HO_SO_BO', 'Sub_Division', 'Year_Target', 'Month_Target']
const whole = (v) => /^\d{1,7}$/.test(v)

// Year target of each office, and a month target when it is not simply one twelfth of the year.
export default function Targets({ base, division, onToast, reload }) {
  const canEdit = useCanEdit()
  const [month, setMonth] = useState(todayIST().slice(0, 7))
  const [sub, setSub] = useState('')
  const [edit, setEdit] = useState({}) // { "<office id>|<0 or month>": text }, for the chosen year
  const [bulk, setBulk] = useState({ type: 'BO', value: '' })
  const [busy, setBusy] = useState(false)
  const fy = finYear(`${month}-01`)
  const m = Number(month.slice(5))
  const offices = useMemo(() => base.offices.filter((o) => typeOf(o) && o.active).map((o) => ({ ...o, sub: o.sub_division || 'Other' }))
    .sort((a, b) => a.sub.localeCompare(b.sub) || (typeOf(a) === 'BO') - (typeOf(b) === 'BO') || a.office_name.localeCompare(b.office_name)), [base])
  const saved = useMemo(() => Object.fromEntries(base.targets.filter((t) => t.fin_year === fy).map((t) => [`${t.office_ref}|${t.month}`, String(t.target)])), [base, fy])
  const val = (o, k) => edit[`${o.id}|${k}`] ?? saved[`${o.id}|${k}`] ?? ''
  const changed = Object.entries(edit).filter(([k, v]) => v !== (saved[k] ?? ''))
  const bad = changed.some(([, v]) => v !== '' && !whole(v))
  const shown = offices.filter((o) => !sub || o.sub === sub)
  const sumYear = shown.reduce((a, o) => a + (Number(val(o, 0)) || 0), 0)
  const sumMonth = shown.reduce((a, o) => a + (val(o, m) !== '' ? Number(val(o, m)) || 0 : Math.round((Number(val(o, 0)) || 0) / 12)), 0)

  const changeMonth = (v) => {
    if (!v) return
    if (changed.length && !window.confirm('Leave without saving the changed targets?')) return
    setEdit({}); setMonth(v)
  }
  const fill = () => setEdit((e) => ({ ...e, ...Object.fromEntries(shown.filter((o) => (bulk.type === 'BO' ? typeOf(o) === 'BO' : typeOf(o) !== 'BO')).map((o) => [`${o.id}|0`, bulk.value])) }))

  const save = async () => {
    setBusy(true)
    try {
      const split = changed.map(([k, v]) => { const [id, mm] = k.split('|'); return { id, month: Number(mm), v } })
      const rows = split.filter((x) => x.v !== '').map((x) => ({ division_id: base.divisionId, office_ref: x.id, fin_year: fy, month: x.month, target: Number(x.v), updated_at: new Date().toISOString() }))
      if (rows.length) { const { error } = await supabase.from('posb_targets').upsert(rows); if (error) throw error }
      for (const mm of [0, m]) {
        const ids = split.filter((x) => x.v === '' && x.month === mm).map((x) => x.id)
        for (let i = 0; i < ids.length; i += 100) {
          const { error } = await supabase.from('posb_targets').delete().eq('fin_year', fy).eq('month', mm).in('office_ref', ids.slice(i, i + 100))
          if (error) throw error
        }
      }
      setEdit({}); onToast({ text: 'Targets saved' }); reload()
    } catch (e) { onToast({ type: 'err', text: posbErr(e) }) } finally { setBusy(false) }
  }

  const template = () => writeWorkbook(`POSB_Targets_${division?.slug}_${month}.xlsx`, [{ sheet: 'Targets', rows: [COLS,
    ...offices.map((o) => [o.office_id, o.office_name, typeOf(o), shortSub(o.sub), val(o, 0) === '' ? null : Number(val(o, 0)), val(o, m) === '' ? null : Number(val(o, m))])] }])
    .catch((e) => onToast({ type: 'err', text: posbErr(e) }))

  const upload = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      const rows = Object.values(await readWorkbook(file))[0] || []
      const byId = Object.fromEntries(offices.map((o) => [o.office_id, o]))
      const next = {}
      let unknown = 0
      for (const r of rows) {
        const id = pick(r, 'Office_Apt_ID')
        if (!id) continue
        const o = byId[id]
        if (!o) { unknown++; continue }
        for (const [k, h] of [[0, 'Year_Target'], [m, 'Month_Target']]) {
          const v = pick(r, h).replace(/,/g, '')
          if (v === '') continue // a blank cell leaves the target as it is
          if (!whole(v)) throw new Error(`${h} of ${o.office_name} must be a whole number`)
          next[`${o.id}|${k}`] = v
        }
      }
      if (!Object.keys(next).length) throw new Error('No targets found. Use the template: Office_Apt_ID, Year_Target, Month_Target')
      setEdit((x) => ({ ...x, ...next }))
      onToast({ text: `Targets read from the file${unknown ? `, ${unknown} unknown offices skipped` : ''}. Check and save.` })
    } catch (err) { onToast({ type: 'err', text: posbErr(err) }) }
  }
  const input = (o, k, hint) => (
    <input className="posb-num" inputMode="numeric" value={val(o, k)} disabled={!canEdit || busy} placeholder={hint} aria-label={`${k ? 'Month' : 'Year'} target of ${o.office_name}`}
      onChange={(e) => setEdit({ ...edit, [`${o.id}|${k}`]: e.target.value.trim() })} />
  )

  return (
    <div className="card">
      <p className="muted small">The target is net addition (opened less closed) for FY {fy.replace('_', '-')}. A blank month target counts as one twelfth of the year target.</p>
      <div className="row wrap gap posb-filter">
        <div className="field"><label htmlFor="pt-month">Month</label><input id="pt-month" type="month" value={month} onChange={(e) => changeMonth(e.target.value)} /></div>
        <div className="field"><label htmlFor="pt-sub">Sub division</label>
          <select id="pt-sub" value={sub} onChange={(e) => setSub(e.target.value)}><option value="">All</option>{subsOf(offices).map((s) => <option key={s} value={s}>{shortSub(s)}</option>)}</select></div>
        <button className="btn c-teal" onClick={template}>Download template</button>
        {canEdit && <label className="btn">Upload Excel<input type="file" accept=".xlsx,.csv" hidden onChange={upload} /></label>}
      </div>
      {canEdit && (
        <div className="row wrap gap posb-filter" style={{ marginTop: 12 }}>
          <div className="field"><label htmlFor="pt-type">Same year target for all shown</label>
            <select id="pt-type" value={bulk.type} onChange={(e) => setBulk({ ...bulk, type: e.target.value })}><option value="BO">B.Os</option><option value="SO">H.O and S.Os</option></select></div>
          <input className="posb-num" inputMode="numeric" value={bulk.value} onChange={(e) => setBulk({ ...bulk, value: e.target.value.trim() })} aria-label="Year target to fill" placeholder="Target" />
          <button className="btn" disabled={!whole(bulk.value)} onClick={fill}>Fill</button>
          <button className="btn primary" disabled={!changed.length || bad || busy} onClick={save}>{busy ? 'Saving…' : `Save targets${changed.length ? ` (${changed.length} changed)` : ''}`}</button>
          {bad && <span className="bad-text small">Targets must be whole numbers</span>}
        </div>
      )}
      <div className="table-wrap posb-tall" style={{ marginTop: 12 }}>
        <table>
          <thead><tr><th>Office</th><th>Type</th><th>Sub division</th><th className="num">Year target</th><th className="num">{monthName(`${month}-01`)} target</th></tr></thead>
          <tbody>
            {shown.map((o) => (
              <tr key={o.id}><td><b>{o.office_name}</b></td><td>{typeOf(o)}</td><td>{shortSub(o.sub)}</td><td className="num">{input(o, 0, '')}</td>
                <td className="num">{input(o, m, whole(val(o, 0)) ? String(Math.round(Number(val(o, 0)) / 12)) : '')}</td></tr>
            ))}
            <tr className="total-row"><td>Total, {shown.length} offices</td><td /><td /><td className="num">{sumYear.toLocaleString('en-IN')}</td><td className="num">{sumMonth.toLocaleString('en-IN')}</td></tr>
          </tbody>
        </table>
      </div>
    </div>
  )
}
