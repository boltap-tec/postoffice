import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { supabase } from '../../supabase'
import { fetchAll, todayIST, fmtDate, fmtTime, copyText } from '../../utils'
import { REASONS, splitArticles, articleProblem, missentErr, missentLink, missentReminder, byOffice } from '../../missent'
import Icon from '../../components/Icon'
import PhotoField, { TakePhoto } from './PhotoField'
import { savePhoto, removePhoto } from './photos'
import './missent.css'

const ScanArticles = lazy(() => import('./ScanArticles'))

const plural = (n) => `${n} article${n === 1 ? '' : 's'}`

// Public page for office staff: /missent/<division-link>. No login.
export default function MissentPublic() {
  const { slug } = useParams()
  const [division, setDivision] = useState(undefined)
  const [tab, setTab] = useState('update')

  useEffect(() => {
    supabase.rpc('division_public', { p_slug: slug }).then(({ data }) => setDivision(data?.[0] || null))
  }, [slug])

  if (division === undefined) return <div className="center muted">Loading…</div>
  if (!division) return <div className="center"><div className="card"><h2>Link not found</h2><p className="muted">Please check the link with your division admin.</p></div></div>
  return (
    <div className="public">
      <header className="public-head">
        <img src="/icon.svg" alt="" width="34" height="34" />
        <div>
          <div className="public-title">{division.name}</div>
          <div className="public-sub">Missent &amp; Redirection daily entry</div>
        </div>
      </header>
      <div className="seg wide">
        <button className={tab === 'update' ? 'on' : ''} onClick={() => setTab('update')}>Update</button>
        <button className={tab === 'status' ? 'on' : ''} onClick={() => setTab('status')}>Status</button>
      </div>
      {tab === 'update' ? <Update division={division} /> : <Status division={division} />}
    </div>
  )
}

// Offices of the division with their status on a date; reload() refreshes it.
function useStatus(divisionId, date) {
  const [state, setState] = useState({ rows: null, error: '' })
  const request = useRef(0)
  const reload = useCallback(() => {
    const id = ++request.current
    fetchAll(() => supabase.rpc('missent_status', { p_division: divisionId, p_date: date }))
      .then((rows) => { if (id === request.current) setState({ rows, error: '' }) })
      .catch((e) => { if (id === request.current) setState({ rows: [], error: missentErr(e) }) })
  }, [divisionId, date])
  useEffect(() => { setState({ rows: null, error: '' }); reload() }, [reload])
  return { ...state, reload }
}

const subsOf = (rows) => [...new Set((rows || []).map((r) => r.sub_division))].filter(Boolean).sort()

function SubSelect({ rows, value, onChange }) {
  return (
    <select aria-label="Sub Division" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">All sub divisions</option>
      {subsOf(rows).map((s) => <option key={s}>{s}</option>)}
    </select>
  )
}

function Update({ division }) {
  const { rows, error, reload } = useStatus(division.id, todayIST())
  const [office, setOffice] = useState(null)
  const [sub, setSubState] = useState(() => sessionStorage.getItem('po.pickSub') || '')
  const setSub = (v) => { setSubState(v); sessionStorage.setItem('po.pickSub', v) }
  const [q, setQ] = useState('')

  if (office) return <MissentForm key={office.id} division={division} office={office} onClose={() => { setOffice(null); reload() }} />
  // A sub division remembered from another division's link must not hide every office.
  const known = subsOf(rows).includes(sub) ? sub : ''
  const list = (rows || []).filter((o) => (!known || o.sub_division === known) &&
    (!q || `${o.office_name} ${o.office_id} ${o.office_pincode}`.toLowerCase().includes(q.toLowerCase().trim())))
  return (
    <div className="card">
      <h3>1. Find your office</h3>
      <div className="field"><label>Sub Division</label><SubSelect rows={rows} value={known} onChange={setSub} /></div>
      <div className="field">
        <label htmlFor="own-office">Search office name / pincode</label>
        <input id="own-office" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type to search…" />
      </div>
      {error && <div className="error">{error}</div>}
      <div className="office-list">
        {list.map((o) => (
          <button key={o.id} className={`office-item ${o.updated ? 'is-ok' : 'is-bad'}`} onClick={() => setOffice(o)}>
            <div className="oi-name">{o.office_name}</div>
            <div className="oi-meta">{o.sub_division} · {o.office_pincode}</div>
            <div className="oi-last">
              {o.updated
                ? <><span className="pill ok">✓ {o.articles ? plural(o.articles) : 'Nil'} today</span> <span>{fmtTime(o.updated_at)}</span></>
                : <><span className="pill bad">Not updated today</span> <span>{o.last_date ? <>Last updated: <b>{fmtDate(o.last_date)}</b></> : 'Never updated'}</span></>}
            </div>
          </button>
        ))}
        {!list.length && !error && <div className="muted small center-text">{rows ? 'No office found' : 'Loading…'}</div>}
      </div>
    </div>
  )
}

// Search the all-India pincode list (PO and HO only) and pick one office.
function OfficeSearch({ id, near, value, onChange }) {
  const [q, setQ] = useState('')
  const [found, setFound] = useState(null) // { q, list, error }
  const term = q.trim()

  useEffect(() => {
    if (term.replace(/[^a-z0-9]/gi, '').length < 2) { setFound(null); return }
    let live = true
    const t = setTimeout(async () => {
      const { data, error } = await supabase.rpc('pin_office_search', { p_q: term, p_near: near || '' })
      if (live) setFound({ q: term, list: data || [], error: error ? missentErr(error) : '' })
    }, 250)
    return () => { live = false; clearTimeout(t) }
  }, [term, near])

  const pick = (o) => { onChange(o); setQ(''); setFound(null) }
  if (value) {
    return (
      <div className="field">
        <label>Office redirected to</label>
        <div className="missent-chosen">
          <div><b>{value.office_name}</b><div className="small muted">{value.pincode} · {value.office_type} · {value.division_name}</div></div>
          <button type="button" className="btn sm" onClick={() => onChange(null)}>Change</button>
        </div>
      </div>
    )
  }
  const ready = found?.q === term
  return (
    <div className="field">
      <label htmlFor={id}>Office redirected to</label>
      <input id={id} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type office name or pincode…" autoComplete="off"
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (ready && found.list[0]) pick(found.list[0]) } }} />
      {found && (
        <div className="missent-results">
          {found.list.map((o, i) => (
            <button type="button" key={`${o.office_name}|${o.pincode}`} className={i === 0 && ready ? 'first' : ''} onClick={() => pick(o)}>
              <b>{o.office_name}</b> · {o.pincode}
              <div className="small muted">{o.office_type}{o.delivery ? '' : ' · Non delivery'} · {o.division_name} · {o.state_name}</div>
            </button>
          ))}
          {found.error ? <div className="error">{found.error}</div> : !found.list.length && <div className="muted small center-text" style={{ padding: 12 }}>No PO or HO found. Try the pincode, or only the first few letters of the name.</div>}
        </div>
      )}
    </div>
  )
}

let nextKey = 1
const newRow = (no = '') => ({ key: nextKey++, no, pin6: '', to: null, area: '', reason: REASONS[0], other: '', photo: null })
const isBlank = (r) => !r.no.trim() && !r.pin6 && !r.to && !r.area.trim() && !r.photo
const cleanNo = (no) => no.toUpperCase().replace(/\s/g, '')

// What is missing or wrong in one article ('' = ready to save).
function rowProblem(r, rows, saved) {
  const no = cleanNo(r.no)
  if (!no) return 'Enter the article number'
  if (articleProblem(no)) return `Article number ${articleProblem(no)}`
  if (saved.has(no)) return 'This article is already entered for this day'
  if (rows.some((x) => x.key !== r.key && cleanNo(x.no) === no)) return 'This article is entered twice'
  if (r.pin6 && !/^[1-9]\d{5}$/.test(r.pin6)) return 'Pincode on the article must have 6 digits'
  if (!r.to) return 'Search and select the office redirected to'
  if (r.reason === 'Other' && !r.other.trim()) return 'Type the reason'
  return ''
}

// One article with its own pincode, redirected office and reason.
function ArticleRow({ row, index, above, near, problem, onChange, onNumbers, onScan, onRemove }) {
  const id = (f) => `${f}-${row.key}`
  const no = cleanNo(row.no)
  // Point out a wrong number as soon as it looks complete, without waiting for Save.
  const early = no.length >= 12 ? articleProblem(no) : ''
  return (
    <fieldset className={`missent-row ${problem ? 'bad' : ''}`}>
      <legend>Article {index + 1}</legend>
      {onRemove && <button type="button" className="btn sm missent-row-x" aria-label={`Remove article ${index + 1}`} onClick={onRemove}>Remove</button>}
      <div className="field">
        <label htmlFor={id('no')}>Article number</label>
        <div className="missent-no">
          <input id={id('no')} value={row.no} placeholder="e.g. ET910267382IN" autoCapitalize="characters" autoComplete="off" spellCheck={false}
            onChange={(e) => {
              const v = e.target.value.toUpperCase()
              // A handheld scanner types the next article right after this one: give it its own block.
              const list = splitArticles(v)
              if (list.length > 1 && list.every((a) => /^[A-Z]{2}\d{9}[A-Z]{2}$/.test(a))) onNumbers(list)
              else onChange({ no: v })
            }}
            onPaste={(e) => {
              const list = splitArticles(e.clipboardData.getData('text'))
              if (list.length > 1) { e.preventDefault(); onNumbers(list) }
            }}
            // Handheld scanners press Enter after the number. Stay here, ready for the next scan.
            onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault() }} />
          <button type="button" className="btn primary" onClick={onScan}><Icon name="camera" size={18} />Scan</button>
        </div>
        {index === 0 && !row.no && <div className="muted small">Type the number, press <b>Scan</b> to use the phone camera, or tap in the box and use a barcode scanner.</div>}
        {early && !problem && <div className="bad-text small">Article number {early}</div>}
      </div>
      <div className="field">
        <label htmlFor={id('pin')}>Pincode on the article <span className="muted small">(leave empty if there is none)</span></label>
        <input id={id('pin')} inputMode="numeric" value={row.pin6} onChange={(e) => onChange({ pin6: e.target.value.replace(/\D/g, '').slice(0, 6) })}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); document.getElementById(id('to'))?.focus() } }} />
      </div>
      <OfficeSearch id={id('to')} near={near} value={row.to} onChange={(to) => onChange({ to })} />
      {!row.to && above?.to && (
        <button type="button" className="btn sm missent-same" onClick={() => onChange({ to: above.to })}>Same as above: {above.to.office_name}</button>
      )}
      <div className="field"><label htmlFor={id('area')}>Village / B.O / area (optional)</label><input id={id('area')} value={row.area} onChange={(e) => onChange({ area: e.target.value })} maxLength={150} /></div>
      <div className="field">
        <label htmlFor={id('reason')}>Reason for redirection</label>
        <select id={id('reason')} value={row.reason} onChange={(e) => onChange({ reason: e.target.value })}>
          {[...REASONS, 'Other'].map((r) => <option key={r}>{r}</option>)}
        </select>
      </div>
      {row.reason === 'Other' && <div className="field"><label htmlFor={id('other')}>Type the reason</label><input id={id('other')} value={row.other} onChange={(e) => onChange({ other: e.target.value })} maxLength={100} /></div>}
      <PhotoField photo={row.photo} onChange={(photo) => onChange({ photo })} />
      {problem && <div className="error" role="alert">{problem}</div>}
    </fieldset>
  )
}

// Entry for one office. `admin`: opened by a division user (no PIN, any past date).
export function MissentForm({ division, office, onClose, admin, startDate }) {
  const [date, setDate] = useState(startDate || todayIST())
  const [day, setDay] = useState(undefined) // undefined = loading, null = not updated
  const [rows, setRows] = useState(() => [newRow()])
  const [checked, setChecked] = useState(false) // Save was pressed: show what each article still needs
  const [scanFor, setScanFor] = useState(null) // key of the article whose Scan button was pressed
  const [name, setName] = useState(() => localStorage.getItem('po.name') || '')
  const [pin, setPin] = useState(() => localStorage.getItem(`po.pin.${division.slug}`) || '')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [ok, setOk] = useState('')
  const request = useRef(0)

  const load = useCallback(async () => {
    const id = ++request.current
    const { data, error } = await supabase.rpc('missent_get', { p_office: office.id, p_date: date })
    if (id !== request.current) return
    if (error) setErr(missentErr(error)); else setDay(data || null)
  }, [office.id, date])
  useEffect(() => { setDay(undefined); setErr(''); setOk(''); load() }, [load])

  const articles = day?.articles || []
  const saved = useMemo(() => new Set((day?.articles || []).map((a) => a.article_no)), [day])

  const run = async (call, message) => {
    setBusy(true); setErr(''); setOk('')
    const { error } = await call
    if (error) { setErr(missentErr(error)); setBusy(false); return false }
    localStorage.setItem('po.name', name)
    if (pin) localStorage.setItem(`po.pin.${division.slug}`, pin)
    await load()
    setOk(message); setBusy(false)
    return true
  }

  const filled = rows.filter((r) => !isBlank(r))
  const problems = Object.fromEntries((filled.length ? filled : rows).map((r) => [r.key, rowProblem(r, rows, saved)]))

  const change = (key, patch) => { setOk(''); setRows((l) => l.map((r) => (r.key === key ? { ...r, ...patch } : r))) }
  const addRow = () => {
    const r = newRow()
    setChecked(false); setOk(''); setRows((l) => [...l, r])
    setTimeout(() => document.getElementById(`no-${r.key}`)?.focus(), 0)
  }
  // Several numbers in one box (pasted, or scanned one after another): the first stays, the others get their own blocks.
  const putNumbers = (key, list) => {
    const others = new Set(rows.filter((r) => r.key !== key).map((r) => cleanNo(r.no)))
    const twice = list.find((a, i) => others.has(a) || list.indexOf(a) !== i)
    const [first, ...rest] = [...new Set(list)].filter((a) => !others.has(a))
    const extra = rest.map((no) => newRow(no))
    setOk(''); setErr(twice ? `${twice} is already in the list` : '')
    setRows((l) => l.flatMap((r) => (r.key === key ? [{ ...r, no: first || '' }, ...extra] : [r])))
    if (extra.length) setTimeout(() => document.getElementById(`no-${extra.at(-1).key}`)?.focus(), 0)
  }
  // From the camera: into the article whose Scan was pressed, then any without a number, then a new block.
  const addScanned = (no) => {
    const fresh = newRow(no)
    setOk('')
    setRows((l) => {
      if (l.some((r) => cleanNo(r.no) === no)) return l
      const at = l.find((r) => r.key === scanFor && !r.no.trim()) || l.find((r) => !r.no.trim())
      return at ? l.map((r) => (r === at ? { ...r, no } : r)) : [...l, fresh]
    })
  }

  const submit = async (e) => {
    e.preventDefault()
    setOk(''); setErr(''); setChecked(true)
    const bad = Object.entries(problems).find(([, p]) => p)
    if (bad) { document.getElementById(`no-${bad[0]}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }); return }
    const done = await run(supabase.rpc('missent_add', {
      p_office: office.id, p_date: date, p_name: name || null, p_pin: pin || null,
      p_articles: filled.map((r) => ({
        article_no: cleanNo(r.no), article_pincode: r.pin6, to_office: r.to.office_name, to_pincode: r.to.pincode,
        area: r.area, reason: r.reason === 'Other' ? r.other.trim() : r.reason,
      })),
    }), `${plural(filled.length)} saved`)
    if (!done) return
    setRows([newRow()]); setChecked(false)
    await uploadPhotos(filled.filter((r) => r.photo))
  }
  // The articles are saved first, so a photo lost on a weak network never loses the entry.
  const uploadPhotos = async (withPhoto) => {
    if (!withPhoto.length) return
    setBusy(true)
    let failed = 0, why = ''
    const { data } = await supabase.rpc('missent_get', { p_office: office.id, p_date: date })
    for (const [i, r] of withPhoto.entries()) {
      setOk(`Articles saved. Uploading photo ${i + 1} of ${withPhoto.length}…`)
      try { await savePhoto(data.articles.find((a) => a.article_no === cleanNo(r.no)).id, r.photo, pin) } catch (e) { failed += 1; why = missentErr(e) }
    }
    await load()
    setOk(failed ? 'Articles saved' : `${plural(filled.length)} saved with ${withPhoto.length} photo${withPhoto.length === 1 ? '' : 's'}`)
    if (failed) setErr(`${failed} photo${failed === 1 ? ' was' : 's were'} not saved. Press "Add photo" on the article below to try again. (${why})`)
    setBusy(false)
  }
  // Add or remove the photo of a saved article.
  const photoJob = async (job, message) => {
    setBusy(true); setErr(''); setOk('')
    try { await job(); setOk(message) } catch (e) { setErr(missentErr(e)) }
    await load()
    setBusy(false)
  }
  const nil = () => run(supabase.rpc('missent_nil', { p_office: office.id, p_date: date, p_name: name || null, p_pin: pin || null }), 'Saved as Nil')
  const remove = async (a) => {
    if (!window.confirm(`Remove ${a.article_no}?`)) return
    if (a.photo) {
      setBusy(true)
      try { await removePhoto(a.id, pin) } catch (e) { setErr(missentErr(e)); setBusy(false); return }
    }
    run(supabase.rpc('missent_remove', { p_id: a.id, p_pin: pin || null }), `${a.article_no} removed`)
  }
  const typed = filled.length > 0
  const close = () => {
    if (!typed || window.confirm('The articles you typed are not saved yet. Leave without saving?')) onClose()
  }

  return (
    <>
      <form className="card" onSubmit={submit}>
        <div className="picked">
          <div>
            <div className="small muted">Received office</div>
            <div className="oi-name">{office.office_name}</div>
            <div className="oi-meta">{office.sub_division} · {office.office_pincode}</div>
          </div>
          <button type="button" className="btn sm" onClick={close}>{admin ? 'Close' : 'Change'}</button>
        </div>
        <div className="field">
          <label htmlFor="missent-date">Date</label>
          <input id="missent-date" type="date" value={date} min={admin ? undefined : todayIST(-7)} max={todayIST()} disabled={busy} onChange={(e) => setDate(e.target.value || todayIST())} />
        </div>
        {!admin && division.pin_required && (
          <div className="field"><label htmlFor="missent-pin">Division PIN</label><input id="missent-pin" value={pin} onChange={(e) => setPin(e.target.value)} inputMode="numeric" /></div>
        )}
        {day === null && (
          <div className="note">
            No missent articles on {fmtDate(date)}?{' '}
            <button type="button" className="btn sm" disabled={busy || typed} onClick={nil}>Mark Nil</button>
          </div>
        )}
        {day && !articles.length && <div className="note">Marked <b>Nil</b>{day.submitted_by ? ` by ${day.submitted_by}` : ''} at {fmtTime(day.updated_at)}. You can still add articles.</div>}

        {rows.map((r, i) => (
          <ArticleRow key={r.key} row={r} index={i} above={rows[i - 1]} near={office.office_pincode} problem={checked ? problems[r.key] : ''}
            onChange={(p) => change(r.key, p)} onNumbers={(list) => putNumbers(r.key, list)} onScan={() => setScanFor(r.key)}
            onRemove={rows.length > 1 ? () => setRows((l) => l.filter((x) => x.key !== r.key)) : null} />
        ))}
        <button type="button" className="btn block missent-more" disabled={busy} onClick={addRow}>+ Add another article</button>
        <div className="field"><label htmlFor="missent-name">Your name (optional)</label><input id="missent-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} /></div>
        {err && <div className="error" role="alert">{err}</div>}
        {ok && <p className="ok-text" role="status">✓ {ok}</p>}
        <button className="btn primary block big-btn" disabled={busy || day === undefined}>{busy ? 'Saving…' : filled.length > 1 ? `Save ${filled.length} articles` : 'Save'}</button>
        {day && !typed && <button type="button" className="btn block" style={{ marginTop: 10 }} onClick={close}>Finish</button>}
      </form>
      {scanFor !== null && (
        <Suspense fallback={null}>
          <ScanArticles taken={new Set([...saved, ...rows.map((r) => cleanNo(r.no))])} onScan={addScanned} onClose={() => setScanFor(null)} />
        </Suspense>
      )}

      {articles.length > 0 && (
        <div className="card">
          <h3>Entered for {fmtDate(date)} ({articles.length})</h3>
          {articles.map((a) => (
            <div key={a.id} className="missent-saved">
              <div>
                <b>{a.article_no}</b>
                <div className="small">→ {a.to_office} · {a.to_pincode}{a.area ? ` (${a.area})` : ''}</div>
                <div className="small muted">{a.reason} · Pincode on article: {a.article_pincode || 'nil'}</div>
                <div className="missent-photo-line">
                  {a.photo
                    ? <><span className="pill ok">✓ Photo</span> <button type="button" className="btn sm" disabled={busy} onClick={() => window.confirm(`Remove the photo of ${a.article_no}?`) && photoJob(() => removePhoto(a.id, pin), 'Photo removed')}>Remove photo</button></>
                    : <TakePhoto label="Add photo" className="btn sm" disabled={busy} onPhoto={(b) => photoJob(() => savePhoto(a.id, b, pin), `Photo of ${a.article_no} saved`)} onError={setErr} />}
                </div>
              </div>
              <button type="button" className="btn sm danger" disabled={busy} aria-label={`Remove ${a.article_no}`} onClick={() => remove(a)}>Remove</button>
            </div>
          ))}
        </div>
      )}
    </>
  )
}

function Status({ division }) {
  const [date, setDate] = useState(todayIST())
  const [sub, setSub] = useState('')
  const [show, setShow] = useState('pending')
  const [copied, setCopied] = useState(false)
  const { rows, error } = useStatus(division.id, date)
  const inSub = (rows || []).filter((r) => !sub || r.sub_division === sub).sort(byOffice)
  const up = inSub.filter((r) => r.updated), pend = inSub.filter((r) => !r.updated)
  const list = show === 'pending' ? pend : up
  const text = missentReminder({ rows: pend, label: fmtDate(date), where: `${division.name}${sub ? ` / ${sub}` : ''}`, link: missentLink(division.slug) })
  return (
    <div className="card">
      <div className="row gap wrap">
        <input type="date" aria-label="Date" value={date} max={todayIST()} onChange={(e) => setDate(e.target.value || todayIST())} />
        <SubSelect rows={rows} value={sub} onChange={setSub} />
      </div>
      {error ? <div className="error">{error}</div> : !rows ? <p className="muted center-text">Loading…</p> : (
        <>
          <div className="stats two" style={{ marginTop: 12 }}>
            <div className={`stat ok click ${show === 'done' ? 'active' : ''}`} onClick={() => setShow('done')}><div className="stat-value">{up.length}</div><div className="stat-label">Updated</div></div>
            <div className={`stat bad click ${show === 'pending' ? 'active' : ''}`} onClick={() => setShow('pending')}><div className="stat-value">{pend.length}</div><div className="stat-label">Not updated</div></div>
          </div>
          {show === 'pending' && pend.length > 0 && (
            <div className="row gap wrap" style={{ marginBottom: 12 }}>
              <a className="btn c-wa" href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer">Share list on WhatsApp</a>
              <button className="btn" onClick={async () => { if (await copyText(text)) { setCopied(true); setTimeout(() => setCopied(false), 2000) } }}>{copied ? 'Copied' : 'Copy list'}</button>
            </div>
          )}
          <div className="office-list">
            {list.map((r) => (
              <div key={r.id} className="office-item static-item">
                <div className="oi-name">{r.office_name}</div>
                <div className="oi-meta">{r.sub_division}{r.updated ? ` · ${r.articles ? plural(r.articles) : 'Nil'} · ${fmtTime(r.updated_at)}` : ''}</div>
              </div>
            ))}
            {!list.length && <div className="muted small center-text">{show === 'pending' ? 'All offices updated' : 'None yet'}</div>}
          </div>
        </>
      )}
    </div>
  )
}
