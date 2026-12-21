import { useEffect, useMemo, useState } from 'react'
import { useParams } from 'react-router-dom'
import { supabase } from '../supabase'
import { fetchAll, todayIST, fmtDate, fmtTime, errMsg, copyText, divisionLink } from '../utils'
import { COUNT_FIELDS, AMOUNT_FIELDS, calcAmounts, countTotal, rupees, notUpdatedText, officeListBlock } from '../aadhar'
import ImageButton from '../components/ImageButton'

const EMPTY = { ...Object.fromEntries(COUNT_FIELDS.map((f) => [f.key, ''])), entry_place: 'Office', camp_details: '', camp_address: '', operator_id: '' }

// Public page for office staff: /d/<division-link>. No login.
export default function PublicEntry() {
  const { slug } = useParams()
  const [division, setDivision] = useState(undefined)
  const [offices, setOffices] = useState([])
  const [tab, setTab] = useState('update')

  useEffect(() => {
    supabase.rpc('division_public', { p_slug: slug }).then(async ({ data }) => {
      const d = data?.[0] || null
      setDivision(d)
      if (d) setOffices(await fetchAll(() => supabase.from('aadhar_station_list').select('id, sub_division, office_id, office_name, station_id')
        .eq('division_id', d.id).eq('active', true).order('sub_division').order('office_name').order('station_id')))
    })
  }, [slug])

  if (division === undefined) return <div className="center muted">Loading…</div>
  if (!division) return <div className="center"><div className="card"><h2>Link not found</h2><p className="muted">Please check the link with your division admin.</p></div></div>

  return (
    <div className="public">
      <header className="public-head">
        <img src="/icon.svg" alt="" width="34" height="34" />
        <div>
          <div className="public-title">{division.name}</div>
          <div className="public-sub">Aadhaar daily update</div>
        </div>
      </header>
      <div className="seg wide">
        <button className={tab === 'update' ? 'on' : ''} onClick={() => setTab('update')}>Update</button>
        <button className={tab === 'status' ? 'on' : ''} onClick={() => setTab('status')}>Status</button>
      </div>
      {tab === 'update'
        ? <UpdateForm division={division} offices={offices} />
        : <StatusView division={division} />}
    </div>
  )
}

// Latest entry per station: { [station id]: { date, at } }.
// Databases without supabase/aadhar-last-update.sql fall back to checking the last 8 days
// (the days an office can still enter); `all` says whether the full history was looked at.
async function loadLastUpdates(divisionId) {
  const map = {}
  try {
    const rows = await fetchAll(() => supabase.rpc('aadhar_last_updates', { p_division: divisionId }))
    for (const r of rows) map[r.station_ref] = { date: r.last_date, at: r.updated_at }
    return { map, all: true }
  } catch {
    const dates = Array.from({ length: 8 }, (_, i) => todayIST(-i))
    const days = await Promise.all(dates.map((d) => fetchAll(() => supabase.rpc('aadhar_status', { p_division: divisionId, p_date: d }))))
    days.forEach((rows, i) => rows.forEach((r) => { if (r.updated && !map[r.station_ref]) map[r.station_ref] = { date: dates[i], at: r.updated_at } }))
    return { map, all: false }
  }
}

function LastUpdate({ last, today, all }) {
  if (last?.date === today) return <div className="oi-last"><span className="pill ok">✓ Updated today</span> <span>{fmtTime(last.at)}</span></div>
  return (
    <div className="oi-last">
      <span className="pill bad">Not updated today</span>{' '}
      <span>{last ? <>Last updated: <b>{fmtDate(last.date)}</b></> : all ? 'Never updated' : 'No update in the last 7 days'}</span>
    </div>
  )
}

function OfficePicker({ division, offices, onPick }) {
  // Reloaded each time the list opens, so an office just saved turns green.
  const [last, setLast] = useState(null)
  useEffect(() => {
    let live = true
    loadLastUpdates(division.id).then((r) => { if (live) setLast(r) }).catch(() => {})
    return () => { live = false }
  }, [division.id])
  const today = todayIST()

  // Keep the chosen sub division while moving from office to office.
  const [sub, setSubState] = useState(() => sessionStorage.getItem('po.pickSub') || '')
  const setSub = (v) => { setSubState(v); sessionStorage.setItem('po.pickSub', v) }
  const [q, setQ] = useState('')
  const subs = useMemo(() => [...new Set(offices.map((o) => o.sub_division))].filter(Boolean).sort(), [offices])
  const list = offices.filter((o) => (!sub || o.sub_division === sub) &&
    (!q || `${o.office_name} ${o.office_id} ${o.station_id}`.toLowerCase().includes(q.toLowerCase().trim())))
  return (
    <div className="card">
      <h3>1. Find your office</h3>
      <div className="field">
        <label>Sub Division</label>
        <select value={sub} onChange={(e) => setSub(e.target.value)}>
          <option value="">All sub divisions</option>
          {subs.map((s) => <option key={s}>{s}</option>)}
        </select>
      </div>
      <div className="field">
        <label>Search office name / office ID / station ID</label>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type to search…" />
      </div>
      <div className="office-list">
        {list.slice(0, 60).map((o) => (
          <button key={o.id} className={`office-item ${!last ? '' : last.map[o.id]?.date === today ? 'is-ok' : 'is-bad'}`} onClick={() => onPick(o)}>
            <div className="oi-name">{o.office_name}</div>
            <div className="oi-meta">{o.sub_division} · ID {o.office_id}{o.station_id ? ` · Station ${o.station_id}` : ''}</div>
            {last && <LastUpdate last={last.map[o.id]} today={today} all={last.all} />}
          </button>
        ))}
        {list.length > 60 && <div className="muted small center-text">{list.length - 60} more — type to narrow down</div>}
        {!list.length && <div className="muted small center-text">No office found</div>}
      </div>
    </div>
  )
}

function UpdateForm({ division, offices }) {
  // Opening the link always starts on "Find your office" (the last office is no longer reopened).
  const [office, setOffice] = useState(null)
  const [date, setDate] = useState(todayIST())
  const [v, setV] = useState(EMPTY)
  const [name, setName] = useState(() => localStorage.getItem('po.name') || '')
  const [pin, setPin] = useState(() => localStorage.getItem(`po.pin.${division.slug}`) || '')
  const [existing, setExisting] = useState(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [done, setDone] = useState(null)

  useEffect(() => {
    if (!office) return
    setExisting(null); setErr('')
    supabase.rpc('get_aadhar_entry', { p_station: office.id, p_date: date }).then(({ data }) => {
      const e = data?.[0] || null
      setExisting(e)
      setV(e ? {
        ...Object.fromEntries(COUNT_FIELDS.map((f) => [f.key, String(e[f.key] ?? 0)])),
        entry_place: e.entry_place || 'Office', camp_details: e.camp_details || '', camp_address: e.camp_address || '',
        operator_id: e.operator_id || '',
      } : { ...EMPTY, operator_id: localStorage.getItem(`po.operator.${office.id}`) || '' })
    })
  }, [office, date])

  const pickOffice = (o) => { setOffice(o); setDone(null) }
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value.replace(/\D/g, '').slice(0, 6) })
  const setText = (k) => (e) => setV({ ...v, [k]: e.target.value })
  const total = countTotal(v)
  const amounts = calcAmounts(v)
  const camp = v.entry_place === 'Camp'

  const submit = async (e) => {
    e.preventDefault()
    setErr('')
    if (COUNT_FIELDS.some((f) => v[f.key] === '')) return setErr('Enter all five counts (type 0 if none)')
    if (camp && (!v.camp_details.trim() || !v.camp_address.trim())) return setErr('Enter the camp details and camp address')
    setBusy(true)
    const { error } = await supabase.rpc('submit_aadhar', {
      p_station: office.id, p_date: date, p_new: Number(v.new_count), p_mbu: Number(v.mbu_count),
      p_mbu_paid: Number(v.mbu_paid_count), p_bio: Number(v.bio_count), p_demo: Number(v.demo_count),
      p_place: v.entry_place, p_camp_details: camp ? v.camp_details.trim() : '', p_camp_address: camp ? v.camp_address.trim() : '',
      p_name: name || null, p_pin: pin || null, p_operator: v.operator_id.trim(),
    })
    setBusy(false)
    if (error) return setErr(errMsg(error))
    localStorage.setItem('po.name', name)
    localStorage.setItem(`po.operator.${office.id}`, v.operator_id.trim())
    if (pin) localStorage.setItem(`po.pin.${division.slug}`, pin)
    setDone({ office, date, ...v, total, ...amounts })
    setOffice(null)
    setV(EMPTY)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  // After saving, go straight back to "Find your office" so the next office can be updated.
  if (!office) {
    return (
      <>
        {done && (
          <div className="done-banner">
            <div className="tick">✓</div>
            <div className="grow">
              <b>Updated successfully</b>
              <div className="small">{done.office.office_name}{done.office.station_id ? ` · ${done.office.station_id}` : ''} · {fmtDate(done.date)}</div>
              <div className="small muted">{done.entry_place === 'Camp' ? 'Camp' : 'In office'} · {done.total} transactions · {rupees(done.amount)}</div>
            </div>
            <button className="btn sm" onClick={() => pickOffice(done.office)}>Edit</button>
          </div>
        )}
        <OfficePicker division={division} offices={offices} onPick={pickOffice} />
      </>
    )
  }

  return (
    <form className="card" onSubmit={submit}>
      <div className="picked">
        <div>
          <div className="small muted">Kit office</div>
          <div className="oi-name">{office.office_name}</div>
          <div className="oi-meta">{office.sub_division} · Office ID {office.office_id}</div>
          {office.station_id && <div className="station">Station ID: <b>{office.station_id}</b></div>}
        </div>
        <button type="button" className="btn sm" onClick={() => setOffice(null)}>Change</button>
      </div>

      <div className="field">
        <label>Date</label>
        <input type="date" value={date} min={todayIST(-7)} max={todayIST()} onChange={(e) => setDate(e.target.value || todayIST())} />
      </div>
      {existing && <div className="note">Already updated{existing.submitted_by ? ` by ${existing.submitted_by}` : ''} at {fmtTime(existing.updated_at)}. You can correct it below.</div>}

      <div className="field">
        <label>Where was the kit used?</label>
        <div className="seg wide">
          {['Office', 'Camp'].map((p) => (
            <button key={p} type="button" className={v.entry_place === p ? 'on' : ''} onClick={() => setV({ ...v, entry_place: p })}>
              {p === 'Office' ? 'In office' : 'Camp'}
            </button>
          ))}
        </div>
      </div>
      {camp && (
        <>
          <div className="field"><label>Camp details</label><input value={v.camp_details} onChange={setText('camp_details')} maxLength={200} placeholder="e.g. School camp, Collectorate special camp" /></div>
          <div className="field"><label>Camp address</label><textarea rows={2} value={v.camp_address} onChange={setText('camp_address')} maxLength={300} placeholder="Place / village where the camp was held" /></div>
        </>
      )}

      <div className="count-grid">
        {COUNT_FIELDS.map((f) => (
          <div className="field" key={f.key}>
            <label>{f.label}{f.fee ? <span className="muted small"> · ₹{f.fee}</span> : <span className="muted small"> · free</span>}</label>
            <input className="big" inputMode="numeric" value={v[f.key]} onChange={set(f.key)} placeholder="0" />
          </div>
        ))}
      </div>
      <div className="total-line">Total transactions: <b>{total}</b></div>
      <AmountBox a={amounts} />

      <div className="field"><label>Operator ID (optional)</label><input value={v.operator_id} onChange={setText('operator_id')} maxLength={40} placeholder="Aadhaar operator ID" autoCapitalize="characters" /></div>
      <div className="field"><label>Your name (optional)</label><input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} /></div>
      {division.pin_required && (
        <div className="field"><label>Division PIN</label><input value={pin} onChange={(e) => setPin(e.target.value)} inputMode="numeric" /></div>
      )}
      {err && <div className="error">{err}</div>}
      <button className="btn primary block big-btn" disabled={busy}>{busy ? 'Saving…' : existing ? 'Update entry' : 'Submit'}</button>
    </form>
  )
}

function AmountBox({ a }) {
  return (
    <div className="amount-box">
      <div className="amount-title">Amount collected</div>
      {AMOUNT_FIELDS.map((f) => (
        <div key={f.key} className={`amount-row ${f.key === 'amount' ? 'grand' : ''}`}><span>{f.label}</span><b>{rupees(a[f.key])}</b></div>
      ))}
    </div>
  )
}

function StatusView({ division }) {
  const [date, setDate] = useState(todayIST())
  const [rows, setRows] = useState(null)
  const [show, setShow] = useState('pending')
  const [sub, setSub] = useState('')
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    setRows(null)
    fetchAll(() => supabase.rpc('aadhar_status', { p_division: division.id, p_date: date })).then(setRows).catch(() => setRows([]))
  }, [date, division.id])

  const subs = useMemo(() => [...new Set((rows || []).map((r) => r.sub_division))].filter(Boolean).sort(), [rows])
  if (!rows) return <p className="muted center-text">Loading…</p>
  const inSub = rows.filter((r) => !sub || r.sub_division === sub)
  const up = inSub.filter((r) => r.updated)
  const pend = inSub.filter((r) => !r.updated)
  const list = show === 'pending' ? pend : up
  const reminder = notUpdatedText({ rows: pend, label: fmtDate(date), where: `${division.name}${sub ? ` / ${sub}` : ''}`, link: divisionLink(division.slug) })

  return (
    <div className="card">
      <div className="row gap wrap">
        <input type="date" value={date} max={todayIST()} onChange={(e) => setDate(e.target.value || todayIST())} />
        <select value={sub} onChange={(e) => setSub(e.target.value)}>
          <option value="">All sub divisions</option>
          {subs.map((s) => <option key={s}>{s}</option>)}
        </select>
      </div>
      <div className="stats two" style={{ marginTop: 12 }}>
        <div className={`stat ok click ${show === 'done' ? 'active' : ''}`} onClick={() => setShow('done')}>
          <div className="stat-value">{up.length}</div><div className="stat-label">Updated</div>
        </div>
        <div className={`stat bad click ${show === 'pending' ? 'active' : ''}`} onClick={() => setShow('pending')}>
          <div className="stat-value">{pend.length}</div><div className="stat-label">Not updated</div>
        </div>
      </div>
      <h3>{show === 'pending' ? 'Not updated' : 'Updated'} — {fmtDate(date)}</h3>
      {show === 'pending' && pend.length > 0 && (
        <div className="row gap wrap" style={{ marginBottom: 12 }}>
          <a className="btn c-wa" href={`https://wa.me/?text=${encodeURIComponent(reminder)}`} target="_blank" rel="noreferrer">Share list on WhatsApp</a>
          <ImageButton label="Share as image" className="btn c-wa" file={`aadhar_not_updated_${division.slug}_${date}`}
            build={() => ({ title: 'Aadhaar: Not Updated', division: `${division.name}${sub ? ` / ${sub}` : ''}`, sub: fmtDate(date),
              blocks: [{ stats: [['Offices', inSub.length], ['Updated', up.length, 'ok'], ['Not updated', pend.length, 'bad']] }, officeListBlock('Not updated', pend)] })} />
          <button className="btn" onClick={async () => { if (await copyText(reminder)) { setCopied(true); setTimeout(() => setCopied(false), 2000) } }}>{copied ? 'Copied' : 'Copy list'}</button>
        </div>
      )}
      <div className="office-list">
        {list.map((r) => (
          <div key={r.station_ref} className="office-item static-item">
            <div className="oi-name">{r.office_name}{r.station_id ? ` · ${r.station_id}` : ''}</div>
            <div className="oi-meta">{r.sub_division}{r.updated ? ` · ${fmtTime(r.updated_at)}` : ''}</div>
          </div>
        ))}
        {!list.length && <div className="muted small center-text">{show === 'pending' ? 'All offices updated 🎉' : 'None yet'}</div>}
      </div>
    </div>
  )
}
