import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '../supabase'
import { useActiveDivision } from '../hooks'
import { useCanEdit } from '../auth'
import { fetchAll, todayIST, fmtDate, downloadCSV, errMsg, finYearStart } from '../utils'
import DivisionPicker from '../components/DivisionPicker'
import Toast from '../components/Toast'
import Icon from '../components/Icon'
import ImageButton from '../components/ImageButton'
import { Stat, Bar, AadharHero, SectionTitle, rangeLabel } from '../components/AadharPerf'
import { rupees, pct, daysInRange } from '../aadhar'

const SCOPES = [['office', 'Office'], ['sub_division', 'Sub division'], ['division', 'Division']]
const scopeLabel = (s) => SCOPES.find(([k]) => k === s)?.[1] || s
const periodKey = (t) => `${t.period_from}|${t.period_to}`

// Quick periods for setting a target.
function monthRange(offset = 0) {
  const [y, m] = todayIST().split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + offset, 1))
  const end = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0))
  return [d.toISOString().slice(0, 10), end.toISOString().slice(0, 10)]
}
function quarterRange() {
  // Financial-year quarters: Apr-Jun, Jul-Sep, Oct-Dec, Jan-Mar.
  const [y, m] = todayIST().split('-').map(Number)
  const start = m >= 4 ? 4 + 3 * Math.floor((m - 4) / 3) : 1
  const s = new Date(Date.UTC(y, start - 1, 1))
  const e = new Date(Date.UTC(y, start + 2, 0))
  return [s.toISOString().slice(0, 10), e.toISOString().slice(0, 10)]
}
function fyRange() {
  const s = finYearStart()
  return [s, `${Number(s.slice(0, 4)) + 1}-03-31`]
}
const QUICK_PERIODS = [['This month', () => monthRange(0)], ['Next month', () => monthRange(1)], ['This quarter', quarterRange], ['This financial year', fyRange]]

// How far a target has got: achieved vs target, and whether it is on track for the days gone by.
function progress(t, achieved) {
  const today = todayIST()
  const total = daysInRange(t.period_from, t.period_to)
  const gone = today < t.period_from ? 0 : today > t.period_to ? total : daysInRange(t.period_from, today)
  const txnPct = pct(achieved.total, t.target_txn)
  const amtPct = pct(achieved.amount, t.target_amount)
  const main = t.target_txn ? txnPct : amtPct
  const timePct = pct(gone, total)
  const over = today > t.period_to
  const status = main >= 100 ? 'achieved' : today < t.period_from ? 'upcoming' : over ? 'missed' : main >= timePct ? 'on_track' : 'behind'
  return { total, gone, txnPct, amtPct, main, timePct, status }
}
const STATUS = {
  achieved: ['ok', 'Achieved'], on_track: ['ok', 'On track'], behind: ['warn', 'Behind'],
  missed: ['bad', 'Not achieved'], upcoming: ['', 'Not started'],
}
const barTone = (p) => (p >= 100 ? '' : p >= 75 ? 'blue' : p >= 50 ? 'warn' : 'bad')

export default function AadharTargets() {
  const ctx = useActiveDivision()
  const { divisionId, division } = ctx
  const canEdit = useCanEdit()
  const [stations, setStations] = useState([])
  const [targets, setTargets] = useState(null)
  const [entries, setEntries] = useState([])
  const [period, setPeriod] = useState('')
  const [scope, setScope] = useState('')
  const [sub, setSub] = useState('')
  const [q, setQ] = useState('')
  const [editing, setEditing] = useState(null)
  const [toast, setToast] = useState(null)
  const onErr = (e) => setToast({ type: 'err', text: errMsg(e) })

  const load = useCallback(async () => {
    if (!divisionId) { setTargets(null); return }
    try {
      const [s, t] = await Promise.all([
        fetchAll(() => supabase.from('aadhar_station_list').select('id, sub_division, office_id, office_name, station_id, active')
          .eq('division_id', divisionId).order('sub_division').order('office_name').order('station_id')),
        fetchAll(() => supabase.from('aadhar_targets').select('*').eq('division_id', divisionId)
          .order('period_from', { ascending: false }).order('period_to', { ascending: false }).order('id')),
      ])
      setStations(s); setTargets(t)
    } catch (e) { onErr(e); setTargets([]) }
  }, [divisionId])
  useEffect(() => { setTargets(null); setPeriod(''); load() }, [load])

  // Distinct target periods, newest first. Default: the period that covers today, else the latest one.
  const periods = useMemo(() => {
    const m = new Map()
    for (const t of targets || []) m.set(periodKey(t), [t.period_from, t.period_to])
    return [...m].sort((a, b) => b[1][0].localeCompare(a[1][0]) || b[1][1].localeCompare(a[1][1]))
  }, [targets])
  useEffect(() => {
    if (period || !periods.length) return
    const today = todayIST()
    setPeriod((periods.find(([, [f, t]]) => f <= today && today <= t) || periods[0])[0])
  }, [periods, period])

  const inPeriod = useMemo(() => (targets || []).filter((t) => period === 'all' || periodKey(t) === period), [targets, period])

  // Daily entries for the dates the shown targets cover.
  useEffect(() => {
    if (!divisionId || !inPeriod.length) { setEntries([]); return }
    const from = inPeriod.reduce((a, t) => (t.period_from < a ? t.period_from : a), inPeriod[0].period_from)
    const to = inPeriod.reduce((a, t) => (t.period_to > a ? t.period_to : a), inPeriod[0].period_to)
    fetchAll(() => supabase.from('aadhar_entries').select('id, station_ref, entry_date, total, amount')
      .eq('division_id', divisionId).gte('entry_date', from).lte('entry_date', to).order('id'))
      .then(setEntries).catch(onErr)
  }, [divisionId, inPeriod])

  const stationById = useMemo(() => Object.fromEntries(stations.map((s) => [s.id, s])), [stations])
  const subs = useMemo(() => [...new Set(stations.map((s) => s.sub_division))].filter(Boolean).sort(), [stations])
  const byStation = useMemo(() => {
    const m = {}
    for (const e of entries) (m[e.station_ref] ||= []).push(e)
    return m
  }, [entries])

  const rows = useMemo(() => inPeriod.map((t) => {
    const ids = t.scope === 'office' ? [t.station_ref]
      : t.scope === 'sub_division' ? stations.filter((s) => s.sub_division === t.sub_division).map((s) => s.id)
        : stations.map((s) => s.id)
    const a = { total: 0, amount: 0, days: 0 }
    for (const id of ids) {
      for (const e of byStation[id] || []) {
        if (e.entry_date < t.period_from || e.entry_date > t.period_to) continue
        a.total += e.total; a.amount += e.amount; a.days++
      }
    }
    const st = stationById[t.station_ref]
    const name = t.scope === 'office' ? (st ? `${st.office_name}${st.station_id ? ` · ${st.station_id}` : ''}` : '(removed office)')
      : t.scope === 'sub_division' ? t.sub_division : division?.name || 'Whole division'
    return { t, st, name, subDiv: t.scope === 'office' ? st?.sub_division || '' : t.scope === 'sub_division' ? t.sub_division : '', a, p: progress(t, a) }
  }), [inPeriod, stations, byStation, stationById, division])

  const shown = rows.filter((r) => (!scope || r.t.scope === scope) && (!sub || r.subDiv === sub) &&
    (!q || `${r.name} ${r.st?.office_id || ''}`.toLowerCase().includes(q.toLowerCase().trim())))

  const sum = shown.reduce((s, r) => ({
    target: s.target + r.t.target_txn, done: s.done + r.a.total, tAmt: s.tAmt + r.t.target_amount, dAmt: s.dAmt + r.a.amount,
  }), { target: 0, done: 0, tAmt: 0, dAmt: 0 })
  const count = (k) => shown.filter((r) => r.p.status === k).length
  const mixed = new Set(shown.map((r) => r.t.scope)).size > 1

  const exportCsv = () => downloadCSV(`aadhar_targets_${division?.slug}_${period === 'all' ? 'all' : period.replace('|', '_to_')}.csv`, shown.map((r) => ({
    Level: scopeLabel(r.t.scope), Name: r.name, 'Sub Division': r.subDiv, Office_id: r.st?.office_id || '', Station_ID: r.st?.station_id || '',
    'Period from': fmtDate(r.t.period_from), 'Period to': fmtDate(r.t.period_to), 'Days gone': `${r.p.gone}/${r.p.total}`,
    'Target transactions': r.t.target_txn, 'Achieved transactions': r.a.total, 'Achievement %': r.t.target_txn ? r.p.txnPct : '',
    'Balance transactions': Math.max(0, r.t.target_txn - r.a.total),
    'Target amount': r.t.target_amount, 'Achieved amount': r.a.amount, 'Amount achievement %': r.t.target_amount ? r.p.amtPct : '',
    Status: STATUS[r.p.status][1], Note: r.t.note,
  })))

  const image = () => ({
    title: 'Aadhaar Target vs Achievement', division: `${division.name}${sub ? ` / ${sub}` : ''}`, sub: [periodText, q.trim() && `Search: ${q.trim()}`],
    blocks: [
      { stats: [['Targets', shown.length], ['Achieved', count('achieved'), 'ok'], ['On track', count('on_track'), 'ok'], ['Behind', count('behind'), 'warn'], ['Not achieved', count('missed'), 'bad']] },
      ...[['target_txn', 'total', 'Transactions', 'txnPct', (v) => v.toLocaleString('en-IN')], ['target_amount', 'amount', 'Amount', 'amtPct', rupees]].map(([tk, ak, name, pk, f]) => ({
        title: name, cols: ['Name', '#Target', '#Achieved', '#Balance', '#%', 'Status'],
        rows: shown.filter((r) => r.t[tk]).map((r) => [
          { t: r.name, sub: [r.t.scope === 'office' && r.subDiv, period === 'all' && rangeLabel(r.t.period_from, r.t.period_to)].filter(Boolean).join(' · ') },
          f(r.t[tk]), f(r.a[ak]), f(Math.max(0, r.t[tk] - r.a[ak])), `${r.p[pk]}%`, { t: STATUS[r.p.status][1], tone: STATUS[r.p.status][0] },
        ]),
      })).filter((b) => b.rows.length),
    ],
  })

  const del = async (t) => {
    if (!window.confirm('Delete this target?')) return
    const { error } = await supabase.from('aadhar_targets').delete().eq('id', t.id)
    if (error) return onErr(error)
    setToast({ text: 'Target deleted' }); load()
  }

  const periodText = period === 'all' ? 'All periods' : period ? rangeLabel(...period.split('|')) : ''

  return (
    <>
      <AadharHero title="Aadhaar Targets" sub="Targets for a period and how much has been achieved" chips={[division?.name, periodText]} />
      <div className="card row wrap gap filter-card" style={{ alignItems: 'flex-end' }}>
        <DivisionPicker ctx={ctx} />
        <div className="field" style={{ margin: 0 }}>
          <label>Target period</label>
          <select value={period} onChange={(e) => setPeriod(e.target.value)} disabled={!periods.length}>
            {!periods.length && <option value="">No targets yet</option>}
            {periods.map(([k, [f, t]]) => <option key={k} value={k}>{rangeLabel(f, t)}</option>)}
            {periods.length > 1 && <option value="all">All periods</option>}
          </select>
        </div>
        <div className="field" style={{ margin: 0 }}>
          <label>Level</label>
          <select value={scope} onChange={(e) => setScope(e.target.value)}>
            <option value="">All levels</option>
            {SCOPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </div>
        <div className="field" style={{ margin: 0 }}>
          <label>Sub Division</label>
          <select value={sub} onChange={(e) => setSub(e.target.value)}>
            <option value="">All</option>
            {subs.map((s) => <option key={s}>{s}</option>)}
          </select>
        </div>
        {canEdit && divisionId && (
          <button className="btn primary" onClick={() => setEditing({})}><Icon name="plus" size={16} />Set target</button>
        )}
      </div>

      {!divisionId ? <p className="muted">Select a division.</p> : !targets ? <p className="muted">Loading…</p> : !targets.length ? (
        <div className="card">
          No targets yet.{canEdit ? <> Click <b>Set target</b> to give offices, sub divisions or the whole division a target for a period.</> : ' Your division admin can set them.'}
        </div>
      ) : (
        <>
          <SectionTitle icon="chart">Achievement — {periodText}</SectionTitle>
          <div className="stats">
            <Stat icon="tasks" label="Targets" value={shown.length} tone="info" />
            <Stat icon="check" label="Achieved" value={count('achieved')} tone="ok" />
            <Stat icon="chart" label="On track" value={count('on_track')} tone="teal" />
            <Stat icon="alert" label="Behind" value={count('behind')} tone="warn" />
            <Stat icon="calendar" label="Not achieved" value={count('missed')} tone="bad" />
            {!mixed && sum.target > 0 && <Stat icon="layers" label="Transactions: achieved / target" value={pct(sum.done, sum.target)} suffix="%" tone="violet" hint={`${sum.done.toLocaleString('en-IN')} of ${sum.target.toLocaleString('en-IN')}`} />}
            {!mixed && sum.tAmt > 0 && <Stat icon="rupee" label="Amount: achieved / target" value={pct(sum.dAmt, sum.tAmt)} suffix="%" tone="ok soft" hint={`${rupees(sum.dAmt)} of ${rupees(sum.tAmt)}`} />}
          </div>
          {mixed && <p className="muted small">Pick one level to see combined achievement % (office, sub division and division targets overlap).</p>}

          <div className="card">
            <div className="row between wrap gap">
              <h3 style={{ margin: 0 }}><span className="h3-icon"><Icon name="report" size={16} /></span>Target vs achievement — {periodText}</h3>
              <div className="row gap wrap">
                <input placeholder="Search office" value={q} onChange={(e) => setQ(e.target.value)} />
                <ImageButton build={image} file={`aadhar_targets_${division?.slug}_${period.replace('|', '_to_')}`} disabled={!shown.length} />
                <button className="btn sm c-green" onClick={exportCsv} disabled={!shown.length}>Export CSV</button>
                <button className="btn sm" onClick={load}>Refresh</button>
              </div>
            </div>
            <div className="table-wrap" style={{ marginTop: 10 }}>
              <table>
                <thead><tr>
                  <th>Level</th><th>Name</th><th>Sub Division</th><th>Period</th><th className="num">Days gone</th>
                  <th className="num">Target txns</th><th className="num">Achieved</th><th className="num">Balance</th><th>Achievement</th>
                  <th className="num">Target ₹</th><th className="num">Achieved ₹</th><th className="num">₹ %</th><th>Status</th>
                  {canEdit && <th>Action</th>}
                </tr></thead>
                <tbody>
                  {shown.map((r) => (
                    <tr key={r.t.id}>
                      <td className="small">{scopeLabel(r.t.scope)}</td>
                      <td><b>{r.name}</b>{r.t.note && <div className="muted small">{r.t.note}</div>}</td>
                      <td className="small">{r.subDiv}</td>
                      <td className="small">{rangeLabel(r.t.period_from, r.t.period_to)}</td>
                      <td className="num small">{r.p.gone}/{r.p.total}</td>
                      <td className="num">{r.t.target_txn ? r.t.target_txn.toLocaleString('en-IN') : '—'}</td>
                      <td className="num"><b>{r.a.total.toLocaleString('en-IN')}</b></td>
                      <td className="num">{r.t.target_txn ? Math.max(0, r.t.target_txn - r.a.total).toLocaleString('en-IN') : ''}</td>
                      <td>{r.t.target_txn ? <Bar pct={r.p.txnPct} tone={barTone(r.p.txnPct)} /> : <span className="muted small">no count target</span>}</td>
                      <td className="num">{r.t.target_amount ? rupees(r.t.target_amount) : '—'}</td>
                      <td className="num">{rupees(r.a.amount)}</td>
                      <td className="num">{r.t.target_amount ? `${r.p.amtPct}%` : ''}</td>
                      <td><span className={`pill ${STATUS[r.p.status][0]}`} title={`Time gone ${r.p.timePct}%`}>{STATUS[r.p.status][1]}</span></td>
                      {canEdit && (
                        <td className="nowrap">
                          <button className="btn sm" onClick={() => setEditing(r.t)} title="Edit"><Icon name="edit" size={14} /></button>{' '}
                          <button className="btn sm danger" onClick={() => del(r.t)} title="Delete"><Icon name="trash" size={14} /></button>
                        </td>
                      )}
                    </tr>
                  ))}
                  {!shown.length && <tr><td colSpan={14} className="muted center-text">Nothing to show.</td></tr>}
                </tbody>
              </table>
            </div>
            <p className="muted small">Achieved figures come from the daily Aadhaar entries within each target's period. "On track" means the achievement % is at least the share of the period that has gone by.</p>
          </div>
        </>
      )}
      {editing && (
        <TargetForm target={editing} divisionId={divisionId} stations={stations.filter((s) => s.active || s.id === editing.station_ref)} subs={subs}
          onClose={() => setEditing(null)} onErr={onErr}
          onSaved={(n, key) => { setEditing(null); setToast({ text: n > 1 ? `${n} targets saved` : 'Target saved' }); if (key) setPeriod(key); load() }} />
      )}
      <Toast msg={toast} onClose={() => setToast(null)} />
    </>
  )
}

function TargetForm({ target, divisionId, stations, subs, onClose, onSaved, onErr }) {
  const isNew = !target.id
  const [m] = useState(() => monthRange(0))
  const [v, setV] = useState({
    scope: target.scope || 'office', station_ref: target.station_ref || '', sub_division: target.sub_division || '',
    period_from: target.period_from || m[0], period_to: target.period_to || m[1],
    target_txn: target.target_txn ? String(target.target_txn) : '', target_amount: target.target_amount ? String(target.target_amount) : '',
    note: target.note || '',
  })
  const [pickSub, setPickSub] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value })
  const setNum = (k) => (e) => setV({ ...v, [k]: e.target.value.replace(/\D/g, '').slice(0, 9) })
  const officeChoices = stations.filter((s) => !pickSub || s.sub_division === pickSub)

  const save = async (e) => {
    e.preventDefault()
    setErr('')
    if (!v.period_from || !v.period_to || v.period_to < v.period_from) return setErr('Pick a valid period (To must be on or after From)')
    if (!Number(v.target_txn) && !Number(v.target_amount)) return setErr('Enter a target for transactions or amount')
    if (v.scope === 'office' && !v.station_ref) return setErr('Pick an office')
    if (v.scope === 'sub_division' && !v.sub_division) return setErr('Pick a sub division')
    const base = {
      division_id: divisionId, scope: v.scope, period_from: v.period_from, period_to: v.period_to,
      target_txn: Number(v.target_txn || 0), target_amount: Number(v.target_amount || 0), note: v.note.trim().slice(0, 200),
    }
    const one = (station_ref, sub_division) => ({ ...base, station_ref, sub_division })
    let rows
    if (v.scope === 'office') rows = v.station_ref === '*' ? officeChoices.map((s) => one(s.id, '')) : [one(v.station_ref, '')]
    else if (v.scope === 'sub_division') rows = v.sub_division === '*' ? subs.map((s) => one(null, s)) : [one(null, v.sub_division)]
    else rows = [one(null, '')]
    if (!rows.length) return setErr('No offices to set a target for')
    setBusy(true)
    const { error } = isNew
      ? await supabase.from('aadhar_targets').insert(rows)
      : await supabase.from('aadhar_targets').update(rows[0]).eq('id', target.id)
    setBusy(false)
    if (error) {
      if (/duplicate|unique/i.test(error.message)) return setErr('A target for this period already exists for this office / sub division. Edit that one instead.')
      return onErr(error)
    }
    onSaved(rows.length, `${v.period_from}|${v.period_to}`)
  }

  return (
    <div className="modal-bg" onClick={onClose}>
      <form className="card modal" onClick={(e) => e.stopPropagation()} onSubmit={save}>
        <h3>{isNew ? 'Set target' : 'Edit target'}</h3>
        <div className="field">
          <label>Target for</label>
          <div className="seg wide">
            {SCOPES.map(([k, l]) => (
              <button key={k} type="button" disabled={!isNew} className={v.scope === k ? 'on' : ''} onClick={() => setV({ ...v, scope: k })}>{l}</button>
            ))}
          </div>
        </div>
        {v.scope === 'office' && (
          <>
            {isNew && (
              <div className="field">
                <label>Sub Division</label>
                <select value={pickSub} onChange={(e) => { setPickSub(e.target.value); setV({ ...v, station_ref: '' }) }}>
                  <option value="">All sub divisions</option>
                  {subs.map((s) => <option key={s}>{s}</option>)}
                </select>
              </div>
            )}
            <div className="field">
              <label>Office</label>
              <select value={v.station_ref} onChange={set('station_ref')} disabled={!isNew}>
                <option value="">Select office…</option>
                {isNew && <option value="*">★ Every office listed ({officeChoices.length}) — same target each</option>}
                {officeChoices.map((s) => <option key={s.id} value={s.id}>{s.office_name}{s.station_id ? ` · ${s.station_id}` : ''}</option>)}
              </select>
            </div>
          </>
        )}
        {v.scope === 'sub_division' && (
          <div className="field">
            <label>Sub Division</label>
            <select value={v.sub_division} onChange={set('sub_division')} disabled={!isNew}>
              <option value="">Select sub division…</option>
              {isNew && subs.length > 1 && <option value="*">★ Every sub division ({subs.length}) — same target each</option>}
              {subs.map((s) => <option key={s}>{s}</option>)}
            </select>
          </div>
        )}
        <div className="row gap wrap">
          <div className="field grow"><label>Period from</label><input type="date" value={v.period_from} onChange={set('period_from')} /></div>
          <div className="field grow"><label>Period to</label><input type="date" value={v.period_to} min={v.period_from} onChange={set('period_to')} /></div>
        </div>
        <div className="row wrap gap" style={{ marginBottom: 10 }}>
          {QUICK_PERIODS.map(([l, fn]) => {
            const [f, t] = fn()
            return <button key={l} type="button" className={`btn sm ${v.period_from === f && v.period_to === t ? 'primary' : ''}`} onClick={() => setV({ ...v, period_from: f, period_to: t })}>{l}</button>
          })}
        </div>
        <div className="row gap wrap">
          <div className="field grow"><label>Target transactions</label><input inputMode="numeric" value={v.target_txn} onChange={setNum('target_txn')} placeholder="e.g. 500" autoFocus /></div>
          <div className="field grow"><label>Target amount ₹ (optional)</label><input inputMode="numeric" value={v.target_amount} onChange={setNum('target_amount')} placeholder="e.g. 40000" /></div>
        </div>
        <div className="field"><label>Note (optional)</label><input value={v.note} onChange={set('note')} maxLength={200} /></div>
        <p className="muted small">Achievement % is worked out automatically from the daily entries for this period.</p>
        {err && <div className="error">{err}</div>}
        <div className="row gap">
          <button className="btn primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </div>
  )
}
