import { useEffect, useMemo, useState } from 'react'
import { useParams } from 'react-router-dom'
import { supabase } from '../supabase'
import { fetchAll, todayIST, fmtDate, fmtTime, errMsg } from '../utils'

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

function OfficePicker({ offices, onPick }) {
  const [sub, setSub] = useState('')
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
          <button key={o.id} className="office-item" onClick={() => onPick(o)}>
            <div className="oi-name">{o.office_name}</div>
            <div className="oi-meta">{o.sub_division} · ID {o.office_id}{o.station_id ? ` · Station ${o.station_id}` : ''}</div>
          </button>
        ))}
        {list.length > 60 && <div className="muted small center-text">{list.length - 60} more — type to narrow down</div>}
        {!list.length && <div className="muted small center-text">No office found</div>}
      </div>
    </div>
  )
}

function UpdateForm({ division, offices }) {
  const key = `po.office.${division.slug}`
  const [office, setOffice] = useState(null)
  const [date, setDate] = useState(todayIST())
  const [v, setV] = useState({ n: '', m: '', o: '' })
  const [name, setName] = useState(() => localStorage.getItem('po.name') || '')
  const [pin, setPin] = useState(() => localStorage.getItem(`po.pin.${division.slug}`) || '')
  const [existing, setExisting] = useState(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [done, setDone] = useState(null)

  // Remember the last office used on this phone.
  useEffect(() => {
    const id = localStorage.getItem(key)
    if (id && offices.length) setOffice(offices.find((o) => o.id === id) || null)
  }, [offices])

  useEffect(() => {
    if (!office) return
    setExisting(null); setErr('')
    supabase.rpc('get_aadhar_entry', { p_station: office.id, p_date: date }).then(({ data }) => {
      const e = data?.[0] || null
      setExisting(e)
      setV(e ? { n: String(e.new_count), m: String(e.mbu_count), o: String(e.other_count) } : { n: '', m: '', o: '' })
    })
  }, [office, date])

  const pickOffice = (o) => { setOffice(o); localStorage.setItem(key, o.id); setDone(null) }
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value.replace(/\D/g, '').slice(0, 6) })
  const total = Number(v.n || 0) + Number(v.m || 0) + Number(v.o || 0)

  const submit = async (e) => {
    e.preventDefault()
    setErr('')
    if (v.n === '' || v.m === '' || v.o === '') return setErr('Enter all three counts (type 0 if none)')
    setBusy(true)
    const { error } = await supabase.rpc('submit_aadhar', {
      p_station: office.id, p_date: date, p_new: Number(v.n), p_mbu: Number(v.m), p_other: Number(v.o),
      p_name: name || null, p_pin: pin || null,
    })
    setBusy(false)
    if (error) return setErr(errMsg(error))
    localStorage.setItem('po.name', name)
    if (pin) localStorage.setItem(`po.pin.${division.slug}`, pin)
    setDone({ office, date, ...v, total })
  }

  if (done) {
    return (
      <div className="card success">
        <div className="tick">✓</div>
        <h2>Updated successfully</h2>
        <p><b>{done.office.office_name}</b>{done.office.station_id ? ` · ${done.office.station_id}` : ''}<br />{fmtDate(done.date)}</p>
        <div className="grid3 summary">
          <div><b>{done.n}</b><span>New</span></div><div><b>{done.m}</b><span>MBU</span></div><div><b>{done.o}</b><span>Other</span></div>
        </div>
        <p className="muted">Total {done.total}</p>
        <div className="row gap center-row">
          <button className="btn" onClick={() => setDone(null)}>Edit again</button>
          <button className="btn" onClick={() => { setDone(null); setOffice(null); localStorage.removeItem(key) }}>Another office</button>
        </div>
      </div>
    )
  }

  if (!office) return <OfficePicker offices={offices} onPick={pickOffice} />

  return (
    <form className="card" onSubmit={submit}>
      <div className="picked">
        <div>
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

      <div className="grid3">
        <div className="field"><label>New</label><input className="big" inputMode="numeric" value={v.n} onChange={set('n')} placeholder="0" /></div>
        <div className="field"><label>MBU</label><input className="big" inputMode="numeric" value={v.m} onChange={set('m')} placeholder="0" /></div>
        <div className="field"><label>Other</label><input className="big" inputMode="numeric" value={v.o} onChange={set('o')} placeholder="0" /></div>
      </div>
      <div className="total-line">Total: <b>{total}</b></div>

      <div className="field"><label>Your name (optional)</label><input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} /></div>
      {division.pin_required && (
        <div className="field"><label>Division PIN</label><input value={pin} onChange={(e) => setPin(e.target.value)} inputMode="numeric" /></div>
      )}
      {err && <div className="error">{err}</div>}
      <button className="btn primary block big-btn" disabled={busy}>{busy ? 'Saving…' : existing ? 'Update entry' : 'Submit'}</button>
    </form>
  )
}

function StatusView({ division }) {
  const [date, setDate] = useState(todayIST())
  const [rows, setRows] = useState(null)
  const [show, setShow] = useState('pending')
  const [sub, setSub] = useState('')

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
