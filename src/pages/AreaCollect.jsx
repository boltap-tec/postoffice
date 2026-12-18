import { useEffect, useMemo, useState, useCallback } from 'react'
import { useParams, useSearchParams, useNavigate, useLocation, Link } from 'react-router-dom'
import { supabase } from '../supabase'
import { fetchAll, errMsg } from '../utils'
import { CATS, catOf, KINDS, shortSub, subInitials, fmtPin, fmtMobile, awOffice, tidyName, deviceToken } from '../area'
import Icon from '../components/Icon'
import Toast from '../components/Toast'
import './area.css'

// Public page: /area/<division-link>. Anyone picks their office and sends its areas / addressees.
// Steps (kept in the URL so the phone's back button works): sub division -> category -> office -> add areas.
export default function AreaCollect() {
  const { slug } = useParams()
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const location = useLocation()
  const [division, setDivision] = useState(undefined)
  const [offices, setOffices] = useState(null)
  const [toast, setToast] = useState(null)

  const loadOffices = useCallback(async (d) => {
    try { setOffices(await fetchAll(() => supabase.rpc('area_offices', { p_division: d.id }))) } catch { setOffices([]) }
  }, [])

  useEffect(() => {
    supabase.rpc('area_public', { p_slug: slug }).then(({ data }) => {
      const d = data?.[0] || null
      setDivision(d)
      if (d) loadOffices(d)
    })
  }, [slug, loadOffices])

  const sd = params.get('sd')
  const cat = params.get('cat')
  const officeId = params.get('office')
  const step = officeId ? 4 : cat ? 3 : sd ? 2 : 1

  useEffect(() => { window.scrollTo({ top: 0 }) }, [step])

  const go = (next) => setParams(next)
  const back = () => {
    if (location.key !== 'default') return navigate(-1)
    const p = {}
    if (step >= 3) p.sd = sd
    if (step >= 4) p.cat = cat
    setParams(p, { replace: true })
  }

  if (division === undefined) return <div className="center loading"><span className="spinner" />Loading…</div>
  if (!division) {
    return <div className="center"><div className="card"><h2>Link not found</h2><p className="muted">Please check the link with your division office.</p></div></div>
  }

  const office = officeId && offices ? offices.find((o) => o.id === officeId) : null
  let title = 'Area Data Collection'
  let sub = `${division.name} · PIN Directory`
  if (step === 2) { title = `${shortSub(sd)} Sub Division`; sub = 'Step 2 · Category of the office' }
  if (step === 3) { title = `${shortSub(sd)} · ${cat}`; sub = 'Step 3 · Select the office' }
  if (step === 4) { title = office?.office_name || 'Office'; sub = office ? `PIN ${fmtPin(office.office_pincode)} · ${shortSub(office.sub_division)} Sub Division` : 'Step 4 · Add areas' }

  return (
    <div className="ac">
      <header className="ac-head">
        <div className="ac-wrap">
          <div className="ac-head-row">
            {step === 1
              ? <span className="ac-logo"><Icon name="mail" size={20} /></span>
              : <button className="ac-back" onClick={back} aria-label="Back"><Icon name="back" size={20} /></button>}
            <div className="ac-head-text">
              <div className="ac-title">{title}</div>
              <div className="ac-sub">{sub}</div>
            </div>
          </div>
          <div className="ac-steps" aria-label={`Step ${step} of 4`}>
            {[1, 2, 3, 4].map((n) => <span key={n} className={n <= step ? 'on' : ''} />)}
          </div>
        </div>
      </header>

      <main className="ac-wrap ac-main">
        {!division.is_open && (
          <div className="ac-closed">Area collection is closed for {division.name} now. You can still see what is listed.</div>
        )}
        {!offices ? <div className="loading"><span className="spinner" />Loading offices…</div>
          : step === 1 ? <SubDivisions offices={offices} division={division} onPick={(s) => go({ sd: s })} />
          : step === 2 ? <Categories offices={offices} sd={sd} onPick={(c) => go({ sd, cat: c })} />
          : step === 3 ? <OfficeList offices={offices} sd={sd} cat={cat} onPick={(o) => go({ sd, cat, office: o.id })} />
          : office ? <OfficeAreas key={office.id} office={office} division={division} onToast={setToast} onChange={() => loadOffices(division)} />
          : <div className="ac-card ac-pad muted">Office not found. <button className="ac-linkbtn" onClick={() => setParams({})}>Start again</button></div>}

        {step === 4 && (
          <p className="ac-foot">
            Entries are published after approval by the division · <Link to={`/area/${division.slug}/directory`}>View in PIN Directory</Link>
          </p>
        )}
        <Contact division={division} />
      </main>
      <Toast msg={toast} onClose={() => setToast(null)} />
    </div>
  )
}

export function Contact({ division }) {
  if (!division.contact_name && !division.contact_mobile) return null
  const tel = String(division.contact_mobile || '').replace(/[^\d+]/g, '')
  return (
    <p className="ac-contact">
      For any query, contact <b>{division.contact_name || 'the division office'}</b>
      {division.contact_designation ? `, ${division.contact_designation}` : ''}
      {tel && <> · <a href={`tel:${tel}`}>{fmtMobile(division.contact_mobile)}</a></>}
    </p>
  )
}

const ChevronRow = () => <Icon name="chevron" size={18} className="ac-chev" />

function SubDivisions({ offices, division, onPick }) {
  const subs = useMemo(() => {
    const m = new Map()
    for (const o of offices) {
      const k = o.sub_division || ''
      const s = m.get(k) || { name: k, total: 0, empty: 0 }
      s.total++
      if (!Number(o.approved)) s.empty++
      m.set(k, s)
    }
    return [...m.values()]
  }, [offices])
  const listed = offices.filter((o) => Number(o.approved) > 0).length

  return (
    <>
      <h1 className="ac-h1">Help us map every area</h1>
      <p className="ac-lead">
        Add the streets, villages, areas and addressees your office delivers to. Each entry is checked by the division before it appears in the PIN Code Directory.
      </p>
      {division.note && <div className="ac-note">{division.note}</div>}
      <div className="ac-label">Step 1 · Select your Sub Division</div>
      {!subs.length && <div className="ac-card ac-pad muted">No offices are set up for this division yet.</div>}
      <div className="ac-grid">
        {subs.map((s) => (
          <button key={s.name} className="ac-card ac-pick" onClick={() => onPick(s.name || 'Other')}>
            <span className="ac-mono">{subInitials(s.name)}</span>
            <span className="ac-pick-text">
              <span className="ac-pick-title">{shortSub(s.name)}</span>
              <span className="ac-pick-meta">
                {s.total} {s.total === 1 ? 'office' : 'offices'}{s.empty > 0 && <> · <span className="ac-red">{s.empty} with no areas</span></>}
              </span>
            </span>
            <ChevronRow />
          </button>
        ))}
      </div>
      {offices.length > 0 && <p className="ac-progress">{listed} of {offices.length} offices have at least one area listed</p>}
    </>
  )
}

const inSub = (o, sd) => (o.sub_division || 'Other') === sd

function Categories({ offices, sd, onPick }) {
  const mine = offices.filter((o) => inSub(o, sd))
  return (
    <>
      <h1 className="ac-h1">Category of the office</h1>
      <p className="ac-lead">Choose the type of your Post Office in {shortSub(sd)} Sub Division.</p>
      <div className="ac-stack">
        {CATS.map((c) => {
          const n = mine.filter((o) => o.category === c.key).length
          if (!n) return null
          return (
            <button key={c.key} className="ac-card ac-pick" onClick={() => onPick(c.key)}>
              <span className={`ac-mono ${c.tone}`}>{c.badge}</span>
              <span className="ac-pick-text">
                <span className="ac-pick-title">{c.label}</span>
                <span className="ac-pick-meta">{n} {n === 1 ? 'office' : 'offices'}</span>
              </span>
              <ChevronRow />
            </button>
          )
        })}
        {!mine.length && <div className="ac-card ac-pad muted">No offices in this sub division.</div>}
      </div>
    </>
  )
}

function OfficeList({ offices, sd, cat, onPick }) {
  const [q, setQ] = useState('')
  const c = catOf(cat)
  const all = offices.filter((o) => inSub(o, sd) && o.category === cat)
  const needle = q.toLowerCase().replace(/\s+/g, '')
  const list = needle
    ? all.filter((o) => `${o.office_name}${o.office_pincode}${awOffice(o)}`.toLowerCase().replace(/\s+/g, '').includes(needle))
    : all
  return (
    <>
      <h1 className="ac-h1">Select your office</h1>
      <p className="ac-lead">{all.length} {c.plural} in {shortSub(sd)} Sub Division.</p>
      <div className="ac-search">
        <Icon name="search" size={18} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type office name or PIN" inputMode="search" />
      </div>
      <div className="ac-legend"><span><i className="dot red" />No areas yet</span><span><i className="dot amber" />Under 5 areas</span></div>
      <div className="ac-stack tight">
        {list.map((o) => {
          const n = Number(o.approved)
          const p = Number(o.pending)
          const aw = cat === 'BO' ? awOffice(o) : ''
          return (
            <button key={o.id} className="ac-card ac-office" onClick={() => onPick(o)}>
              <span className="ac-pick-text">
                <span className="ac-office-name">{o.office_name}</span>
                <span className="ac-pick-meta">
                  PIN {fmtPin(o.office_pincode)}{aw && ` · A/w ${aw}`}{p > 0 && ` · ${p} awaiting approval`}
                </span>
              </span>
              <span className={`ac-count ${n === 0 ? 'zero' : n < 5 ? 'low' : ''}`}>{n} {n === 1 ? 'area' : 'areas'}</span>
              <ChevronRow />
            </button>
          )
        })}
        {!list.length && <div className="ac-card ac-pad muted">No office matches “{q}”.</div>}
      </div>
    </>
  )
}

const EMPTY_FORM = { kind: 'area', name: '', beat: '' }

function OfficeAreas({ office, division, onToast, onChange }) {
  const token = useMemo(deviceToken, [])
  const [rows, setRows] = useState(null)
  const [f, setF] = useState(EMPTY_FORM)
  const [by, setBy] = useState(() => localStorage.getItem('po.name') || '')
  const [editing, setEditing] = useState(null)
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const c = catOf(office.category)
  const aw = awOffice(office)

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('area_office_entries', { p_office: office.id, p_token: token })
    if (error) { setRows([]); return onToast({ type: 'err', text: errMsg(error) }) }
    setRows(data || [])
  }, [office.id, token, onToast])
  useEffect(() => { load() }, [load])

  const listed = (rows || []).filter((r) => r.status === 'approved' && !r.replaces)
  const awaiting = (rows || []).filter((r) => r.status === 'pending')
  const mineCount = (rows || []).filter((r) => r.mine).length
  const corrections = new Map((rows || []).filter((r) => r.replaces && r.status === 'pending').map((r) => [r.replaces, r]))
  const shown = (rows || []).filter((r) => !r.replaces)
  const beats = [...new Set((rows || []).map((r) => r.beat_no).filter(Boolean))]
    .sort((a, b) => (Number(a) || 1e9) - (Number(b) || 1e9) || a.localeCompare(b)).slice(0, 12)
  const needle = q.trim().toLowerCase()
  const visible = needle ? shown.filter((r) => r.name.toLowerCase().includes(needle) || r.beat_no === needle) : shown

  const startEdit = (r) => {
    setEditing(r)
    setF({ kind: r.kind, name: r.name, beat: r.beat_no || '' })
    setErr('')
    window.scrollTo({ top: document.querySelector('.ac-form')?.offsetTop - 80 || 0, behavior: 'smooth' })
  }
  const cancelEdit = () => { setEditing(null); setF((x) => ({ ...EMPTY_FORM, kind: x.kind })); setErr('') }

  const submit = async (e) => {
    e.preventDefault()
    setErr('')
    const name = tidyName(f.name)
    if (name.length < 2) return setErr(f.kind === 'area' ? 'Enter the area / street / village name' : 'Enter the addressee / firm name')
    setBusy(true)
    const { data, error } = await supabase.rpc('area_submit', {
      p_office: office.id, p_kind: f.kind, p_name: name, p_beat: f.beat.trim(), p_by: by.trim() || null,
      p_token: token, p_replaces: editing?.id || null,
    })
    setBusy(false)
    if (error) return setErr(errMsg(error))
    if (by.trim()) localStorage.setItem('po.name', by.trim())
    onToast({ text: data?.correction ? 'Change sent for approval' : data?.changed ? 'Entry updated' : `“${name}” sent for approval` })
    setEditing(null)
    setF((x) => ({ ...EMPTY_FORM, kind: x.kind, beat: x.beat }))
    load()
    onChange()
  }

  const withdraw = async (r) => {
    if (!window.confirm(`Remove “${r.name}”? It has not been approved yet.`)) return
    const { error } = await supabase.rpc('area_withdraw', { p_id: r.id, p_token: token })
    if (error) return onToast({ type: 'err', text: errMsg(error) })
    if (editing?.id === r.id) cancelEdit()
    onToast({ text: 'Removed' })
    load()
    onChange()
  }

  const isArea = f.kind === 'area'
  return (
    <>
      <section className="ac-card ac-office-card">
        <div className="ac-oc-top">
          <div>
            <div className="ac-oc-name">{office.office_name} <span className={`ac-type ${c.tone}`}>{office.category}</span></div>
            <div className="ac-pick-meta">{shortSub(office.sub_division)} Sub Division{aw && ` · A/w ${aw}`}</div>
          </div>
          <div className="ac-pin">
            <div className="ac-pin-label">PIN CODE</div>
            <div className="ac-pin-value">{fmtPin(office.office_pincode)}</div>
          </div>
        </div>
        <div className="ac-oc-stats">
          <div><b>{rows ? listed.length : '–'}</b><span>Listed</span></div>
          <div><b>{rows ? awaiting.length : '–'}</b><span>Awaiting</span></div>
          <div><b>{rows ? mineCount : '–'}</b><span>Sent by you</span></div>
        </div>
      </section>

      <div className="ac-label">{editing ? 'Change entry' : 'Step 4 · Add area or addressee'}</div>
      <form className="ac-card ac-form" onSubmit={submit}>
        <div className="ac-seg" role="tablist">
          {Object.entries(KINDS).map(([k, label]) => (
            <button key={k} type="button" role="tab" aria-selected={f.kind === k} className={f.kind === k ? 'on' : ''}
              onClick={() => setF({ ...f, kind: k })}>{label}</button>
          ))}
        </div>
        {editing && (
          <div className="ac-editing">
            Changing <b>{editing.name}</b>.{' '}
            {editing.status === 'approved' ? 'The change is shown after approval.' : 'It is still awaiting approval.'}
          </div>
        )}
        <label className="ac-flabel" htmlFor="ac-name">{isArea ? 'Area / street / village name' : 'Addressee / office / firm name'}</label>
        <input id="ac-name" className="ac-input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={150}
          placeholder={isArea ? 'e.g. Gandhi Nagar 2nd Street' : 'e.g. Govt. Higher Secondary School'} disabled={!division.is_open} />
        <label className="ac-flabel" htmlFor="ac-beat">Beat No. <span>(optional)</span></label>
        <input id="ac-beat" className="ac-input" value={f.beat} onChange={(e) => setF({ ...f, beat: e.target.value.slice(0, 10) })}
          placeholder="e.g. 3" inputMode="numeric" disabled={!division.is_open} />
        {beats.length > 0 && (
          <div className="ac-chips">
            {beats.map((b) => (
              <button key={b} type="button" className={`ac-chip ${f.beat === b ? 'on' : ''}`} onClick={() => setF({ ...f, beat: f.beat === b ? '' : b })}>Beat {b}</button>
            ))}
          </div>
        )}
        <label className="ac-flabel" htmlFor="ac-by">Your name <span>(optional)</span></label>
        <input id="ac-by" className="ac-input" value={by} onChange={(e) => setBy(e.target.value)} maxLength={80}
          placeholder="e.g. R. Kumar, BPM" disabled={!division.is_open} />
        {err && <div className="ac-err">{err}</div>}
        <div className="ac-actions">
          {editing && <button type="button" className="ac-btn ghost" onClick={cancelEdit}>Cancel</button>}
          <button className="ac-btn" disabled={busy || !division.is_open}>
            {busy ? 'Sending…' : editing ? 'Save change' : <><Icon name="plus" size={18} />Add</>}
          </button>
        </div>
      </form>

      <div className="ac-label">Already in the directory <span className="ac-pill">{rows ? shown.filter((r) => r.status !== 'rejected').length : '…'}</span></div>
      {shown.length > 6 && (
        <div className="ac-search">
          <Icon name="search" size={18} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search areas of this office" />
        </div>
      )}
      <div className="ac-card ac-list">
        {!rows && <div className="loading"><span className="spinner" /></div>}
        {rows && !shown.length && <div className="ac-pad muted">Nothing listed yet. Be the first to add an area for {office.office_name}.</div>}
        {rows && shown.length > 0 && !visible.length && <div className="ac-pad muted">No entry matches “{q}”.</div>}
        {visible.map((r) => {
          const fix = corrections.get(r.id)
          return (
            <div key={r.id} className={`ac-row ${editing?.id === r.id ? 'sel' : ''}`}>
              <div className="ac-row-text">
                <div className="ac-row-name">{r.name}</div>
                {(r.kind === 'addressee' || r.beat_no || fix) && (
                  <div className="ac-row-meta">
                    {[r.kind === 'addressee' && 'Addressee', r.beat_no && `Beat ${r.beat_no}`].filter(Boolean).join(' · ')}
                    {fix && <span className="ac-fix">Change awaiting: {fix.name}{fix.beat_no ? ` (Beat ${fix.beat_no})` : ''}</span>}
                  </div>
                )}
              </div>
              <div className="ac-row-side">
                {r.status === 'pending' && <span className="ac-tag wait">Awaiting</span>}
                {r.status === 'rejected' && <span className="ac-tag no">Not approved</span>}
                {division.is_open && r.status === 'approved' && (
                  <button className="ac-mini" onClick={() => startEdit(r)}><Icon name="edit" size={14} />Edit</button>
                )}
                {division.is_open && r.mine && r.status === 'pending' && (
                  <button className="ac-mini" onClick={() => startEdit(r)} aria-label={`Edit ${r.name}`}><Icon name="edit" size={14} /></button>
                )}
                {r.mine && r.status !== 'approved' && (
                  <button className="ac-mini danger" onClick={() => withdraw(r)} aria-label={`Remove ${r.name}`}><Icon name="trash" size={14} /></button>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </>
  )
}

// Public PIN Code Directory: /area/<division-link>/directory
export function AreaDirectory() {
  const { slug } = useParams()
  const [division, setDivision] = useState(undefined)
  const [q, setQ] = useState('')
  const [rows, setRows] = useState(null)

  useEffect(() => {
    supabase.rpc('area_public', { p_slug: slug }).then(({ data }) => setDivision(data?.[0] || null))
  }, [slug])

  useEffect(() => {
    if (!division) return
    const term = q.trim()
    if (term.length < 2) { setRows(null); return }
    const t = setTimeout(async () => {
      const { data } = await supabase.rpc('area_directory', { p_division: division.id, p_q: term, p_limit: 100 })
      setRows(data || [])
    }, 300)
    return () => clearTimeout(t)
  }, [q, division])

  if (division === undefined) return <div className="center loading"><span className="spinner" />Loading…</div>
  if (!division) return <div className="center"><div className="card"><h2>Link not found</h2></div></div>

  return (
    <div className="ac">
      <header className="ac-head">
        <div className="ac-wrap">
          <div className="ac-head-row">
            <Link className="ac-back" to={`/area/${division.slug}`} aria-label="Back"><Icon name="back" size={20} /></Link>
            <div className="ac-head-text">
              <div className="ac-title">PIN Code Directory</div>
              <div className="ac-sub">{division.name}</div>
            </div>
          </div>
        </div>
      </header>
      <main className="ac-wrap ac-main">
        <h1 className="ac-h1">Find the PIN code of an area</h1>
        <p className="ac-lead">Search an area, street, village, addressee, post office or PIN code.</p>
        <div className="ac-search">
          <Icon name="search" size={18} />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. Gandhi Nagar" inputMode="search" />
        </div>
        {rows && (
          <div className="ac-card ac-list">
            {!rows.length && <div className="ac-pad muted">Nothing found for “{q.trim()}”.</div>}
            {rows.map((r) => (
              <div key={r.id} className="ac-row">
                <div className="ac-row-text">
                  <div className="ac-row-name">{r.name}</div>
                  <div className="ac-row-meta">
                    {r.office_name}{r.category === 'BO' && r.sub_office_name ? ` · A/w ${r.sub_office_name}` : ''}
                    {r.beat_no ? ` · Beat ${r.beat_no}` : ''}
                  </div>
                </div>
                <div className="ac-dir-pin">{fmtPin(r.office_pincode)}</div>
              </div>
            ))}
            {rows.length >= 100 && <div className="ac-pad muted small">Showing the first 100. Type more to narrow down.</div>}
          </div>
        )}
        <p className="ac-foot"><Link to={`/area/${division.slug}`}>Add a missing area</Link></p>
        <Contact division={division} />
      </main>
    </div>
  )
}
