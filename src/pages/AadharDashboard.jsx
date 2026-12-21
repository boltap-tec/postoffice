import { useEffect, useMemo, useState, useCallback } from 'react'
import { supabase } from '../supabase'
import { useActiveDivision } from '../hooks'
import { useCanEdit } from '../auth'
import { fetchAll, todayIST, fmtDate, fmtTime, copyText, downloadCSV, errMsg, divisionLink } from '../utils'
import DivisionPicker from '../components/DivisionPicker'
import Toast from '../components/Toast'
import Icon from '../components/Icon'
import ImageButton from '../components/ImageButton'
import { Stat, Bar, RangePicker, GroupTable, rangeLabel, AadharHero, SectionTitle, WideTable } from '../components/AadharPerf'
import { COUNT_FIELDS, AMOUNT_FIELDS, calcAmounts, countTotal, rupees, entryColumns, daysInRange, officeRows, statsOf, groupStats, pct, notUpdatedText, officeListBlock, officeFiguresBlock } from '../aadhar'

export { Stat, Bar }

const ENTRY_COLS = 'id, station_ref, division_id, entry_date, entry_place, ' + [...COUNT_FIELDS, ...AMOUNT_FIELDS].map((f) => f.key).join(', ') + ', total'

export default function AadharDashboard() {
  const ctx = useActiveDivision()
  const { divisionId, setDivisionId, canPick } = ctx
  const [range, setRange] = useState({ from: todayIST(), to: todayIST() })
  const [toast, setToast] = useState(null)
  const { from, to } = range

  return (
    <>
      <AadharHero title="Aadhaar Dashboard" sub={`Live update status and performance · ${rangeLabel(from, to)}`}
        chips={[ctx.division?.name || (canPick ? 'All divisions' : ''), from === to ? 'Single day' : `${daysInRange(from, to)} days`]} />
      <div className="card row wrap gap filter-card" style={{ alignItems: 'flex-end' }}>
        <DivisionPicker ctx={ctx} allowAll />
        <RangePicker from={from} to={to} onChange={(f, t) => setRange({ from: f, to: t })} />
      </div>
      {canPick && !divisionId
        ? <Overview from={from} to={to} divisions={ctx.divisions} onPick={setDivisionId} onErr={(e) => setToast({ type: 'err', text: errMsg(e) })} />
        : divisionId
          ? <DivisionView divisionId={divisionId} division={ctx.division} from={from} to={to} onToast={setToast} />
          : <p className="muted">No division assigned.</p>}
      <Toast msg={toast} onClose={() => setToast(null)} />
    </>
  )
}

function Overview({ from, to, divisions, onPick, onErr }) {
  const [data, setData] = useState(null)
  useEffect(() => {
    setData(null)
    Promise.all([
      fetchAll(() => supabase.from('aadhar_station_list').select('id, division_id, sub_division').eq('active', true).order('id')),
      fetchAll(() => supabase.from('aadhar_entries').select(ENTRY_COLS).gte('entry_date', from).lte('entry_date', to).order('id')),
    ]).then(([s, e]) => setData({ s, e })).catch((err) => { onErr(err); setData({ s: [], e: [] }) })
  }, [from, to])
  if (!data) return <p className="muted">Loading…</p>
  const days = daysInRange(from, to)
  const rows = officeRows(data.s, data.e)
  const all = statsOf(rows, days)
  const byDiv = Object.fromEntries(groupStats(rows, (r) => r.division_id, days).map((g) => [g.key, g]))
  const groups = divisions.map((d) => ({ ...(byDiv[d.id] || statsOf([], days, d.id)), key: d.id, name: d.name }))
  return (
    <>
      <Summary all={all} days={days} />
      <GroupTable title={`All divisions — ${rangeLabel(from, to)}`} label="Division" groups={groups} days={days} where="All divisions"
        onPick={onPick} exportName={`aadhar_divisions_${from}_to_${to}.csv`} hint="Click a division to see its sub divisions and offices." />
    </>
  )
}

function Summary({ all, days, filter, setFilter, camps }) {
  const single = days === 1
  const f = setFilter ? (k) => () => setFilter(k) : () => undefined
  return (
    <>
      <SectionTitle icon="office">Update status</SectionTitle>
      <div className="stats">
        <Stat icon="office" label="Total offices" value={all.offices} tone="info" active={filter === 'all'} onClick={setFilter && f('all')} />
        <Stat icon="check" label={single ? 'Updated' : 'Updated all days'} value={all.full} tone="ok" active={filter === 'done'} onClick={setFilter && f('done')} />
        <Stat icon="calendar" label={single ? 'Not updated' : 'Missed a day'} value={all.missed} tone="bad" active={filter === 'pending'} onClick={setFilter && f('pending')} hint={setFilter && 'Tap to see list'} />
        <Stat icon="report" label="Nil performance" value={all.nil} tone="warn" active={filter === 'nil'} onClick={setFilter && f('nil')} hint={setFilter && 'No transactions'} />
        <Stat icon="chart" label="Update %" value={all.updPct} suffix="%" tone="violet" />
        <Stat icon="chart" label="Performance %" value={all.perfPct} suffix="%" tone="teal" hint="Offices with transactions" />
        {camps != null && <Stat icon="truck" label={single ? 'Kits at camp' : 'Camp days'} value={camps} tone="amber" />}
      </div>
      <SectionTitle icon="users">Transactions</SectionTitle>
      <div className="stats">
        {COUNT_FIELDS.map((x) => <Stat key={x.key} label={x.short} value={all.t[x.key]} tone="info soft" />)}
        <Stat icon="layers" label="Total transactions" value={all.t.total} tone="info solid" />
      </div>
      <SectionTitle icon="rupee">Amount collected</SectionTitle>
      <div className="stats">
        {AMOUNT_FIELDS.map((x) => <Stat key={x.key} icon={x.key === 'amount' ? 'rupee' : undefined} label={x.short} value={all.t[x.key]} money tone={x.key === 'amount' ? 'ok solid' : 'ok soft'} />)}
      </div>
    </>
  )
}

const FILTERS = [['all', 'All'], ['pending', 'Not updated'], ['done', 'Updated'], ['nil', 'Nil performance']]

function DivisionView({ divisionId, division, from, to, onToast }) {
  const canEdit = useCanEdit()
  const [offices, setOffices] = useState(null)
  const [entries, setEntries] = useState([])
  const [filter, setFilter] = useState('all')
  const [sub, setSub] = useState('')
  const [q, setQ] = useState('')
  const [sort, setSort] = useState('sub')
  const [editing, setEditing] = useState(null)
  const [view, setView] = useState('all')
  const single = from === to
  const act = single && canEdit
  const days = daysInRange(from, to)

  const load = useCallback(async () => {
    try {
      const [o, e] = await Promise.all([
        fetchAll(() => supabase.from('aadhar_station_list').select('id, sub_division, office_id, office_name, station_id')
          .eq('division_id', divisionId).eq('active', true).order('sub_division').order('office_name').order('station_id')),
        fetchAll(() => supabase.from('aadhar_entries').select('*').eq('division_id', divisionId)
          .gte('entry_date', from).lte('entry_date', to).order('entry_date').order('id')),
      ])
      setOffices(o); setEntries(e)
    } catch (err) { onToast({ type: 'err', text: errMsg(err) }) }
  }, [divisionId, from, to])

  useEffect(() => { setOffices(null); load() }, [load])
  useEffect(() => { const t = setInterval(load, 60000); return () => clearInterval(t) }, [load])

  const rows = useMemo(() => officeRows(offices || [], entries), [offices, entries])
  const subGroups = useMemo(() => groupStats(rows, (r) => r.sub_division, days), [rows, days])
  const subs = subGroups.map((g) => g.key)

  if (!offices) return <p className="muted">Loading…</p>
  if (!offices.length) return <div className="card">No Aadhaar stations yet. Add Aadhaar Station IDs to offices on the <b>Office Details</b> page.</div>

  const inSub = rows.filter((r) => !sub || r.sub_division === sub)
  const all = statsOf(inSub, days)
  const notUpdated = inSub.filter((r) => r.days < days)
  const nil = inSub.filter((r) => !r.t.total)
  const camps = inSub.reduce((a, r) => a + r.camps, 0)
  const pick = { all: inSub, done: inSub.filter((r) => r.days >= days), pending: notUpdated, nil }[filter]
  const shown = pick
    .filter((r) => !q || `${r.office_name} ${r.office_id} ${r.station_id}`.toLowerCase().includes(q.toLowerCase()))
    .slice()
    .sort(sort === 'high' ? (a, b) => b.t.total - a.t.total || b.t.amount - a.t.amount
      : sort === 'low' ? (a, b) => a.t.total - b.t.total || a.t.amount - b.t.amount
        : () => 0)
  const grand = all.t.total

  const where = `${division?.name || ''}${sub ? ` / ${sub}` : ''}`
  const link = division ? divisionLink(division.slug) : ''
  const listText = filter === 'nil'
    ? `*Aadhaar nil performance - ${rangeLabel(from, to)}*\n${where}\n\n${nil.map((r, i) => `${i + 1}. ${r.office_name}${r.station_id ? ` (${r.station_id})` : ''} - ${r.sub_division}${r.days ? '' : ' (not updated)'}`).join('\n')}`
    : notUpdatedText({ rows: notUpdated, label: rangeLabel(from, to), where, link, days })
  const listCount = filter === 'nil' ? nil.length : notUpdated.length
  const listName = filter === 'nil' ? 'nil performance' : 'not-updated'

  const filterName = FILTERS.find(([k]) => k === filter)[1]
  const image = () => ({
    title: filter === 'pending' ? 'Aadhaar: Not Updated' : filter === 'nil' ? 'Aadhaar: Nil Performance' : 'Aadhaar: Office Wise', division: where, sub: [rangeLabel(from, to), q.trim() && `Search: ${q.trim()}`],
    blocks: [
      { stats: [['Offices', all.offices], [single ? 'Updated' : 'Updated all days', all.full, 'ok'], [single ? 'Not updated' : 'Missed a day', all.missed, 'bad'], ['Nil performance', all.nil, 'warn']] },
      filter === 'pending' || filter === 'nil' ? officeListBlock(filterName, shown, filter === 'pending' ? days : 1) : officeFiguresBlock(`Office wise: ${filterName}`, shown, days),
    ],
  })

  const status = (r) => single
    ? (r.days ? (r.t.total ? <span className="pill ok">Updated</span> : <span className="pill warn">Nil</span>) : <span className="pill bad">Pending</span>)
    : <span className={`pill ${r.days >= days ? 'ok' : 'bad'}`}>{r.days}/{days} days</span>

  return (
    <>
      <Summary all={all} days={days} filter={filter} setFilter={setFilter} camps={camps} />

      <GroupTable title={`Sub division wise performance — ${rangeLabel(from, to)}`} label="Sub Division" groups={subGroups} days={days} where={division?.name}
        selected={sub} onPick={(s) => setSub(sub === s ? '' : s)} exportName={`aadhar_subdivisions_${division?.slug}_${from}_to_${to}.csv`}
        hint="Click a sub division to filter the office list." />

      <div className="card">
        <div className="row between wrap gap">
          <h3 style={{ margin: 0 }}>
            <span className="h3-icon"><Icon name="office" size={16} /></span>Office wise — {FILTERS.find(([k]) => k === filter)[1]} — {rangeLabel(from, to)}{sub ? ` · ${sub}` : ''}
          </h3>
          <div className="row wrap gap">
            {(filter === 'pending' || filter === 'nil') && listCount > 0 && (
              <>
                <button className="btn sm" onClick={async () => { await copyText(listText); onToast({ text: `${listCount} ${listName} offices copied` }) }}>Copy {listName} list</button>
                <a className="btn sm c-wa" href={`https://wa.me/?text=${encodeURIComponent(listText)}`} target="_blank" rel="noreferrer">WhatsApp text</a>
              </>
            )}
            <ImageButton build={image} file={`aadhar_${filter}_${division?.slug}_${from}_to_${to}`} disabled={!shown.length} />
            <button className="btn sm c-green" onClick={() => downloadCSV(`aadhar_offices_${division?.slug}_${from}_to_${to}.csv`, shown.map((r) => ({
              From: from, To: to, 'Sub Division': r.sub_division, Office_id: r.office_id, office_name: r.office_name, Station_ID: r.station_id,
              'Days updated': r.days, 'Days missed': days - r.days, 'Update %': pct(r.days, days), 'Nil performance': r.t.total ? 'No' : 'Yes',
              'Camp days': r.camps, ...(single ? { Place: r.entry?.entry_place ?? '', 'Camp details': r.entry?.camp_details ?? '', 'Camp address': r.entry?.camp_address ?? '', 'Operator ID': r.entry?.operator_id ?? '' } : {}),
              ...entryColumns(r.t), 'Share of transactions %': pct(r.t.total, grand),
              ...(single ? { 'Updated by': r.entry?.submitted_by ?? '', 'Updated at': r.entry ? fmtTime(r.entry.updated_at) : '' } : {}),
            })))}>Export CSV</button>
            <button className="btn sm" onClick={load}>Refresh</button>
          </div>
        </div>
        <div className="row wrap gap" style={{ margin: '10px 0' }}>
          <div className="seg">
            {FILTERS.map(([k, l]) => (
              <button key={k} className={filter === k ? 'on' : ''} onClick={() => setFilter(k)}>{l}</button>
            ))}
          </div>
          <select value={sub} onChange={(e) => setSub(e.target.value)}>
            <option value="">All sub divisions</option>
            {subs.map((s) => <option key={s} value={s}>{s || '—'}</option>)}
          </select>
          <select value={sort} onChange={(e) => setSort(e.target.value)}>
            <option value="sub">Sort: sub division</option>
            <option value="high">Sort: highest transactions</option>
            <option value="low">Sort: lowest transactions</option>
          </select>
          <input className="grow" placeholder="Search office" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <WideTable view={view} onView={setView}>
          <table>
            <thead><tr>{act && <th className="stick act-col">Action</th>}<th className={`stick ${act ? 'stick2' : ''}`}>Office</th><th>Status</th><th>Sub Division</th><th>Office ID</th><th>Station ID</th><th>{single ? 'Place' : 'Camp days'}</th>{single && <th>Operator ID</th>}{COUNT_FIELDS.map((f) => <th key={f.key} className="num col-cnt">{f.short}</th>)}<th className="num col-cnt">Total</th><th className="num col-cnt">Share %</th>{AMOUNT_FIELDS.map((f) => <th key={f.key} className="num col-amt">{f.short}</th>)}{single && <th>By / at</th>}</tr></thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.id}>
                  {act && <td className="stick act-col"><button className={`btn sm ${r.entry ? '' : 'primary'}`} onClick={() => setEditing(r)}>{r.entry ? 'Edit' : 'Enter'}</button></td>}
                  <td className={`stick ${act ? 'stick2' : ''}`}><b>{r.office_name}</b></td>
                  <td>{status(r)}</td>
                  <td className="small">{r.sub_division}</td><td>{r.office_id}</td><td>{r.station_id}</td>
                  <td className="small">{single
                    ? (r.entry ? (r.entry.entry_place === 'Camp' ? <span title={r.entry.camp_address}>Camp: {r.entry.camp_details}<br /><span className="muted">{r.entry.camp_address}</span></span> : 'Office') : '')
                    : <span className="num">{r.camps || ''}</span>}</td>
                  {single && <td>{r.entry?.operator_id || ''}</td>}
                  {COUNT_FIELDS.map((f) => <td key={f.key} className="num col-cnt">{r.days ? r.t[f.key] : ''}</td>)}
                  <td className="num col-cnt"><b>{r.days ? r.t.total : ''}</b></td>
                  <td className="num small col-cnt">{r.days ? `${pct(r.t.total, grand)}%` : ''}</td>
                  {AMOUNT_FIELDS.map((f) => <td key={f.key} className="num col-amt">{r.days ? (f.key === 'amount' ? <b>{rupees(r.t[f.key])}</b> : rupees(r.t[f.key])) : ''}</td>)}
                  {single && <td className="small muted">{r.entry ? `${r.entry.submitted_by || ''} ${fmtTime(r.entry.updated_at)}` : ''}</td>}
                </tr>
              ))}
              {!shown.length && <tr><td colSpan={20} className="muted center-text">{filter === 'pending' ? 'All offices updated 🎉' : 'Nothing to show.'}</td></tr>}
            </tbody>
          </table>
        </WideTable>
        {!single && canEdit && <p className="muted small">Pick a single date (e.g. Today) to enter or correct an office's figures.</p>}
      </div>
      {editing && <AdminEntry row={editing} divisionId={divisionId} date={from} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); onToast({ text: 'Saved' }) }} onErr={(e) => onToast({ type: 'err', text: errMsg(e) })} />}
    </>
  )
}

// Admin can enter/correct any date (no 7-day limit).
function AdminEntry({ row, divisionId, date, onClose, onSaved, onErr }) {
  const [v, setV] = useState({
    ...Object.fromEntries(COUNT_FIELDS.map((f) => [f.key, row.entry?.[f.key] ?? ''])),
    entry_place: row.entry?.entry_place || 'Office', camp_details: row.entry?.camp_details || '', camp_address: row.entry?.camp_address || '',
    operator_id: row.entry?.operator_id || '',
  })
  const [err, setErr] = useState('')
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value.replace(/\D/g, '') })
  const setText = (k) => (e) => setV({ ...v, [k]: e.target.value })
  const camp = v.entry_place === 'Camp'
  const save = async (e) => {
    e.preventDefault()
    if (camp && (!v.camp_details.trim() || !v.camp_address.trim())) return setErr('Enter the camp details and camp address')
    const { error } = await supabase.from('aadhar_entries').upsert({
      station_ref: row.id, entry_date: date, division_id: divisionId,
      ...Object.fromEntries(COUNT_FIELDS.map((f) => [f.key, Number(v[f.key] || 0)])),
      entry_place: v.entry_place, camp_details: camp ? v.camp_details.trim() : '', camp_address: camp ? v.camp_address.trim() : '',
      operator_id: v.operator_id.trim(), submitted_by: 'Admin',
    }, { onConflict: 'station_ref,entry_date' })
    if (error) return onErr(error)
    onSaved()
  }
  const del = async () => {
    if (!window.confirm('Delete this entry? The office will show as not updated.')) return
    const { error } = await supabase.from('aadhar_entries').delete().eq('id', row.entry.id)
    if (error) return onErr(error)
    onSaved()
  }
  return (
    <div className="modal-bg" onClick={onClose}>
      <form className="card modal" onClick={(e) => e.stopPropagation()} onSubmit={save}>
        <h3>{row.office_name}{row.station_id ? ` · ${row.station_id}` : ''}</h3>
        <p className="muted small">{row.sub_division} · Office ID {row.office_id} · {fmtDate(date)}</p>
        <div className="seg wide">
          {['Office', 'Camp'].map((p) => (
            <button key={p} type="button" className={v.entry_place === p ? 'on' : ''} onClick={() => setV({ ...v, entry_place: p })}>{p === 'Office' ? 'In office' : 'Camp'}</button>
          ))}
        </div>
        {camp && (
          <>
            <div className="field"><label>Camp details</label><input value={v.camp_details} onChange={setText('camp_details')} maxLength={200} /></div>
            <div className="field"><label>Camp address</label><textarea rows={2} value={v.camp_address} onChange={setText('camp_address')} maxLength={300} /></div>
          </>
        )}
        <div className="count-grid">
          {COUNT_FIELDS.map((f, i) => (
            <div className="field" key={f.key}><label>{f.label}</label><input inputMode="numeric" value={v[f.key]} onChange={set(f.key)} autoFocus={i === 0} /></div>
          ))}
        </div>
        <div className="field"><label>Operator ID (optional)</label><input value={v.operator_id} onChange={setText('operator_id')} maxLength={40} /></div>
        <div className="amount-box">
          <div className="amount-row"><span>Total transactions</span><b>{countTotal(v)}</b></div>
          {AMOUNT_FIELDS.map((f) => (
            <div key={f.key} className={`amount-row ${f.key === 'amount' ? 'grand' : ''}`}><span>{f.label}</span><b>{rupees(calcAmounts(v)[f.key])}</b></div>
          ))}
        </div>
        {err && <div className="error">{err}</div>}
        <div className="row gap between">
          <div className="row gap"><button className="btn primary">Save</button><button type="button" className="btn" onClick={onClose}>Cancel</button></div>
          {row.entry && <button type="button" className="btn danger" onClick={del}>Delete entry</button>}
        </div>
      </form>
    </div>
  )
}
