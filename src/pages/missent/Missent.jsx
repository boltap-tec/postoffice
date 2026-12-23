import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../../supabase'
import { useActiveDivision } from '../../hooks'
import { useAuth, useCanEdit } from '../../auth'
import { fetchAll, todayIST, fmtDate, copyText } from '../../utils'
import { daysInRange } from '../../aadhar'
import { writeWorkbook } from '../../excel'
import { missentErr, missentLink, missentReminder, missentRows, missentStatus, byOffice, countBy } from '../../missent'
import DivisionPicker from '../../components/DivisionPicker'
import { Stat, RangePicker, rangeLabel } from '../../components/AadharPerf'
import ImageButton from '../../components/ImageButton'
import Toast from '../../components/Toast'
import MissentLinkCard from '../../components/MissentLinkCard'
import { MissentForm } from './MissentEntry'
import { PhotoView } from './PhotoField'
import ClearPhotos from './ClearPhotos'
import { removePhoto } from './photos'
import './missent.css'

const VIEWS = [['articles', 'Articles'], ['offices', 'Consolidation, office wise'], ['to', 'Redirected office wise'], ['updated', 'Updated'], ['pending', 'Not updated']]

export default function Missent() {
  const ctx = useActiveDivision()
  const { divisionId, division } = ctx
  const canEdit = useCanEdit()
  const { isSuper } = useAuth()
  const [range, setRange] = useState({ from: todayIST(), to: todayIST() })
  const { from, to } = range
  const [sub, setSub] = useState('')
  const [office, setOffice] = useState('')
  const [q, setQ] = useState('')
  const [view, setView] = useState('articles')
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [entry, setEntry] = useState(null) // office being entered by a division user
  const [photo, setPhoto] = useState(null) // article whose photo is open
  const [toast, setToast] = useState(null)
  const request = useRef(0)

  const load = useCallback(async () => {
    const id = ++request.current
    if (!divisionId) return
    const inRange = (table, cols) => fetchAll(() => supabase.from(table).select(cols).eq('division_id', divisionId).gte('entry_date', from).lte('entry_date', to).order('entry_date').order('id'))
    try {
      const [offices, days, articles] = await Promise.all([
        fetchAll(() => supabase.from('offices').select('id, sub_division, office_id, office_name, office_type, office_pincode, active').eq('division_id', divisionId).order('sub_division').order('office_name').order('id')),
        inRange('missent_days', 'id, office_ref, entry_date'), inRange('missent_articles', '*'),
      ])
      if (id === request.current) { setData({ offices, days, articles }); setError('') }
    } catch (e) { if (id === request.current) setError(missentErr(e)) }
  }, [divisionId, from, to])
  useEffect(() => { setData(null); setError(''); load() }, [load])
  useEffect(() => { setSub(''); setOffice(''); setEntry(null) }, [divisionId])

  const days = daysInRange(from, to)
  const all = useMemo(() => (data ? missentRows(data.offices, data.days, data.articles) : []), [data])
  const byId = useMemo(() => Object.fromEntries((data?.offices || []).map((o) => [o.id, o])), [data])
  const subs = [...new Set(all.map((r) => r.sub_division))].filter(Boolean).sort()
  const rows = all.filter((r) => (!sub || r.sub_division === sub) && (!office || r.id === office))
  const isPending = (r) => r.active && r.days < days
  const pending = rows.filter(isPending), updated = rows.filter((r) => !isPending(r))
  const nil = rows.filter((r) => r.days && !r.articles).length
  const total = rows.reduce((s, r) => s + r.articles, 0)
  const term = q.trim().toLowerCase()
  const articles = (data?.articles || []).filter((a) => {
    const o = byId[a.office_ref]
    return (!sub || o?.sub_division === sub) && (!office || a.office_ref === office) &&
      (!term || `${a.article_no} ${o?.office_name} ${a.to_office} ${a.to_pincode} ${a.article_pincode} ${a.area} ${a.reason}`.toLowerCase().includes(term))
  }).sort((a, b) => byOffice(byId[a.office_ref] || {}, byId[b.office_ref] || {})) // same office: stays in date order
  const toRows = countBy(articles, (a) => `${a.to_office}|${a.to_pincode}|${a.to_division}`)
    .map((r) => { const [name, pin, div] = r.key.split('|'); return { name, pin, div, n: r.n } })
    .sort((a, b) => byOffice({ office_name: a.name }, { office_name: b.name }) || a.pin.localeCompare(b.pin))

  const label = rangeLabel(from, to)
  const where = division ? `${division.name}${sub ? ` / ${sub}` : ''}` : ''
  const link = division ? missentLink(division.slug) : ''
  const reminder = missentReminder({ rows: pending, label, where, link, days })
  const file = `missent_${division?.slug}_${from}${from === to ? '' : `_to_${to}`}`
  const missLabel = days === 1 ? 'Not updated' : 'Missed a day'
  const upLabel = days === 1 ? 'Updated' : 'Updated all days'
  const officeTable = view === 'pending' ? pending : view === 'updated' ? updated : rows
  const officeTotal = officeTable.reduce((s, r) => s + r.articles, 0)
  // The search box shows only on the article views; leaving them clears it, so the counts always match.
  const show = (v) => { setView(v); if (v !== 'articles' && v !== 'to') setQ('') }

  const officeSheet = (sheet, list) => ({ sheet, rows: [
    ['Sl no', 'Office', 'Office Pincode', 'Sub Division', 'Status', `Days updated (of ${days})`, 'Articles'],
    ...list.map((r, i) => [i + 1, r.office_name, r.office_pincode || '', r.sub_division || '', missentStatus(r, days), r.days, r.articles]),
    ['', 'Total', '', '', '', '', list.reduce((s, r) => s + r.articles, 0)],
  ] })
  // "Missent" has the same columns as the division's Missent & Redirection sheet. A search exports only the articles found.
  const exportExcel = async () => {
    try {
      await writeWorkbook(`${file}.xlsx`, [...(term ? [] : [officeSheet('Consolidation', rows)]), { sheet: 'Missent', rows: [
        ['Sl no', 'Date', 'Received office', 'Received office Pincode', 'Article No', 'Pincode on the article', 'Office Redirected to', 'Redirected office Pincode', 'Village / B.O / area', 'Reasons for Redirection'],
        ...articles.map((a, i) => [i + 1, fmtDate(a.entry_date), byId[a.office_ref]?.office_name || '', byId[a.office_ref]?.office_pincode || '', a.article_no, a.article_pincode || 'nil', a.to_office, a.to_pincode, a.area, a.reason]),
      ] }, ...(term ? [] : [officeSheet('Updated', updated), officeSheet('Not updated', pending)])])
    } catch (e) { setToast({ type: 'err', text: missentErr(e) }) }
  }
  const image = () => ({
    title: view === 'pending' ? 'Missent & Redirection: Not Updated' : view === 'updated' ? 'Missent & Redirection: Updated' : 'Missent & Redirection', division: where, sub: label,
    blocks: [
      { stats: [['Offices', rows.length], ['Articles', articles.length], ['Nil', nil], [missLabel, pending.length, 'bad']] },
      view !== 'articles' && view !== 'to' ? {
        title: `${view === 'pending' ? missLabel : view === 'updated' ? upLabel : 'Consolidation, office wise'} (${officeTable.length})`, empty: view === 'pending' ? 'All offices updated' : 'No offices',
        cols: ['Office', 'Status', ...(days > 1 ? ['#Days updated'] : []), '#Articles'],
        rows: officeTable.map((r) => [{ t: r.office_name, sub: r.sub_division }, { t: missentStatus(r, days), tone: r.days < days ? 'bad' : r.articles ? 'ok' : 'warn' }, ...(days > 1 ? [`${r.days} / ${days}`] : []), r.articles]),
        total: officeTable.length ? ['Total', '', ...(days > 1 ? [''] : []), officeTotal] : null,
      }
        : view === 'to' ? { title: 'Redirected office wise', empty: 'Nil', cols: ['Office', 'Pincode', '#Articles'], rows: toRows.map((r) => [r.name, r.pin, r.n]) }
        : { title: 'Articles', empty: 'Nil', cols: ['Received office', 'Article No', 'Redirected to', 'Reason'], rows: articles.map((a) => [{ t: byId[a.office_ref]?.office_name || '', sub: days > 1 ? fmtDate(a.entry_date) : undefined }, a.article_no, { t: a.to_office, sub: a.to_pincode }, a.reason]) },
    ],
  })
  const remove = async (a) => {
    if (!window.confirm(`Delete article ${a.article_no} of ${byId[a.office_ref]?.office_name}?`)) return
    if (a.photo) {
      try { await removePhoto(a.id) } catch (e) { setToast({ type: 'err', text: missentErr(e) }); return }
    }
    const { error: e } = await supabase.rpc('missent_remove', { p_id: a.id })
    setToast(e ? { type: 'err', text: missentErr(e) } : { text: 'Deleted' })
    load()
  }

  return (
    <>
      <section className="hero">
        <h2>Missent &amp; Redirection</h2>
        <div className="hero-sub">Articles received wrongly and where they were redirected · {label}</div>
      </section>
      <div className="card row wrap gap filter-card" style={{ alignItems: 'flex-end' }}>
        <DivisionPicker ctx={ctx} />
        <RangePicker from={from} to={to} onChange={(f, t) => setRange({ from: f, to: t })} />
        <div className="field" style={{ margin: 0 }}>
          <label htmlFor="m-sub">Sub Division</label>
          <select id="m-sub" value={sub} onChange={(e) => { setSub(e.target.value); setOffice('') }}><option value="">All</option>{subs.map((s) => <option key={s}>{s}</option>)}</select>
        </div>
        <div className="field" style={{ margin: 0 }}>
          <label htmlFor="m-office">Received office</label>
          <select id="m-office" value={office} onChange={(e) => setOffice(e.target.value)}>
            <option value="">All</option>
            {all.filter((r) => !sub || r.sub_division === sub).map((r) => <option key={r.id} value={r.id}>{r.office_name}</option>)}
          </select>
        </div>
      </div>
      {error && <div className="error" role="alert">{error}</div>}
      {!divisionId ? <p className="muted">Select a division.</p> : error ? null : !data || !division ? <p className="muted">Loading…</p> : (
        <>
          <div className="stats">
            <Stat icon="office" label="Offices" value={rows.length} tone="info" />
            <Stat icon="mail" label="Articles" value={total} tone="violet" active={view === 'articles'} onClick={() => show('articles')} />
            <Stat icon="check" label={upLabel} value={updated.length} tone="ok" active={view === 'updated'} onClick={() => show('updated')} />
            <Stat icon="report" label="Nil" value={nil} tone="warn" hint="Updated, no articles" />
            <Stat icon="calendar" label={missLabel} value={pending.length} tone="bad" active={view === 'pending'} onClick={() => show('pending')} />
          </div>
          <div className="card">
            <div className="row between wrap gap">
              <div className="seg small-seg wrap-seg">{VIEWS.map(([k, l]) => <button key={k} className={view === k ? 'on' : ''} onClick={() => show(k)}>{l}</button>)}</div>
              <div className="row wrap gap">
                {view === 'pending' && pending.length > 0 && (
                  <>
                    <button className="btn sm" onClick={async () => { if (await copyText(reminder)) setToast({ text: `${pending.length} offices copied` }) }}>Copy list</button>
                    <a className="btn sm c-wa" href={`https://wa.me/?text=${encodeURIComponent(reminder)}`} target="_blank" rel="noreferrer">WhatsApp list</a>
                  </>
                )}
                <ImageButton build={image} file={`${file}_${view}`} />
                <button className="btn sm c-green" disabled={term ? !articles.length : !rows.length} onClick={exportExcel}>Export Excel</button>
              </div>
            </div>
            {(view === 'articles' || view === 'to') && (
              <div className="field" style={{ margin: '12px 0' }}><input aria-label="Search articles" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search article number, office, pincode, reason…" /></div>
            )}
            <div className="table-wrap tall" style={{ marginTop: 10 }}>
              {view === 'articles' && (
                <table>
                  <thead><tr><th>Sl</th><th>Date</th><th>Received office</th><th>Article No</th><th>Pincode on article</th><th>Redirected to</th><th>Reason</th><th>Photo</th><th>Entered by</th>{canEdit && <th />}</tr></thead>
                  <tbody>
                    {articles.map((a, i) => (
                      <tr key={a.id}>
                        <td>{i + 1}</td><td className="nowrap">{fmtDate(a.entry_date)}</td>
                        <td><b>{byId[a.office_ref]?.office_name}</b><div className="small muted">{byId[a.office_ref]?.office_pincode}</div></td>
                        <td className="nowrap"><b>{a.article_no}</b></td><td>{a.article_pincode || 'nil'}</td>
                        <td>{a.to_office} · {a.to_pincode}{a.area && <div className="small muted">{a.area}</div>}</td>
                        <td>{a.reason}</td><td>{a.photo && <button className="btn sm" aria-label={`Photo of ${a.article_no}`} onClick={() => setPhoto(a)}>View</button>}</td><td className="small">{a.submitted_by}</td>
                        {canEdit && <td className="right"><button className="btn sm danger" aria-label={`Delete ${a.article_no}`} onClick={() => remove(a)}>Delete</button></td>}
                      </tr>
                    ))}
                    {!articles.length && <tr><td colSpan={10} className="muted center-text">No articles.</td></tr>}
                  </tbody>
                </table>
              )}
              {view !== 'articles' && view !== 'to' && (
                <table>
                  <thead><tr><th>Sl</th><th>Office</th><th>Sub Division</th><th>Pincode</th><th>Status</th><th className="num">Days updated</th><th className="num">Articles</th>{canEdit && <th />}</tr></thead>
                  <tbody>
                    {officeTable.map((r, i) => (
                      <tr key={r.id}>
                        <td>{i + 1}</td><td><b>{r.office_name}</b></td><td className="small">{r.sub_division}</td><td>{r.office_pincode}</td>
                        <td><span className={`pill ${r.days < days ? 'bad' : r.articles ? 'ok' : 'warn'}`}>{missentStatus(r, days)}</span></td>
                        <td className={`num ${r.days < days ? 'bad-text' : ''}`}>{r.days} / {days}</td><td className="num"><b>{r.articles}</b></td>
                        {canEdit && <td className="right">{r.active && <button className="btn sm" onClick={() => setEntry(r)}>Enter / edit</button>}</td>}
                      </tr>
                    ))}
                    {!officeTable.length && <tr><td colSpan={8} className="muted center-text">{view === 'pending' ? 'All offices updated.' : 'No offices.'}</td></tr>}
                  </tbody>
                  {officeTable.length > 0 && <tfoot><tr className="total-row"><td /><td>Total, {officeTable.length} offices</td><td colSpan={4} /><td className="num">{officeTotal}</td>{canEdit && <td />}</tr></tfoot>}
                </table>
              )}
              {view === 'to' && (
                <table>
                  <thead><tr><th>Redirected to</th><th>Pincode</th><th>Division</th><th className="num">Articles</th></tr></thead>
                  <tbody>
                    {toRows.map((r) => <tr key={`${r.name}|${r.pin}`}><td><b>{r.name}</b></td><td>{r.pin}</td><td>{r.div}</td><td className="num"><b>{r.n}</b></td></tr>)}
                    {!toRows.length && <tr><td colSpan={4} className="muted center-text">No articles.</td></tr>}
                  </tbody>
                </table>
              )}
            </div>
          </div>
          <MissentLinkCard division={division} onToast={setToast} />
          {isSuper && <ClearPhotos key={division.id} division={division} onDone={load} />}
        </>
      )}
      {entry && division && (
        <div className="modal-bg">
          <div className="modal missent-modal" role="dialog" aria-modal="true" aria-label={`Entry for ${entry.office_name}`}>
            <MissentForm admin division={division} office={entry} startDate={to} onClose={() => { setEntry(null); load() }} />
          </div>
        </div>
      )}
      {photo && <PhotoView article={photo} office={byId[photo.office_ref]?.office_name} onClose={() => setPhoto(null)} />}
      <Toast msg={toast} onClose={() => setToast(null)} />
    </>
  )
}
