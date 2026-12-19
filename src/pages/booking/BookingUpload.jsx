import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '../../supabase'
import { useActiveDivision } from '../../hooks'
import { todayIST, fmtTime, fmtNum } from '../../utils'
import DivisionPicker from '../../components/DivisionPicker'
import { rangeLabel } from '../../components/AadharPerf'
import Toast from '../../components/Toast'
import Icon from '../../components/Icon'
import { readBookingFile, datesFromName, clashes, sameDivision, daysBetween } from '../../booking'
import { BookingHead, loadUploads, bookingErr } from './parts'

const n = (v) => Number(v).toLocaleString('en-IN')

export default function BookingUpload() {
  const ctx = useActiveDivision()
  const { divisionId, division } = ctx
  const [uploads, setUploads] = useState(null)
  const [files, setFiles] = useState([]) // chosen files, waiting for their dates
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [toast, setToast] = useState(null)
  const input = useRef(null)
  const request = useRef(0)
  const nextId = useRef(1)

  const load = useCallback(async () => {
    const id = ++request.current
    if (!divisionId) return
    try {
      const list = await loadUploads(divisionId)
      if (id === request.current) { setUploads(list); setError('') }
    } catch (e) { if (id === request.current) setError(bookingErr(e)) }
  }, [divisionId])
  useEffect(() => { setUploads(null); setFiles([]); load() }, [load])

  const choose = async (list) => {
    const added = await Promise.all([...list].map(async (file) => {
      const dates = datesFromName(file.name)
      const base = { id: nextId.current++, name: file.name, ...dates, mode: dates.from !== dates.to ? 'period' : 'day' }
      try { return { ...base, data: await readBookingFile(file) } } catch (e) { return { ...base, error: e.message } }
    }))
    setFiles((f) => [...f, ...added])
    if (input.current) input.current.value = ''
  }
  const patch = (id, p) => setFiles((f) => f.map((x) => (x.id === id ? { ...x, ...p } : x)))

  // What stops a file from being saved, or needs a yes first.
  const check = (f) => {
    if (f.error) return { stop: f.error }
    if (!f.from || !f.to) return { stop: 'Select the booking date' }
    if (f.to < f.from) return { stop: 'To date is before From date' }
    if (f.to > todayIST()) return { stop: 'Date cannot be in the future' }
    const { inside, across } = clashes(uploads || [], f.from, f.to)
    if (across.length) return { stop: `These dates are already part of the upload for ${rangeLabel(across[0].from_date, across[0].to_date)}` }
    if (files.some((o) => o.id !== f.id && !o.error && o.from && o.to && o.from <= f.to && o.to >= f.from)) return { stop: 'Another chosen file has the same dates' }
    return { inside, wrong: f.data.divisions.filter((d) => !sameDivision(d, division?.name)) }
  }
  const checks = files.map(check)
  const ready = files.length > 0 && uploads && division && checks.every((c) => !c.stop)

  const save = async () => {
    const ask = files.flatMap((f, i) => [
      ...(checks[i].wrong.length ? [`${f.name} is for ${checks[i].wrong.join(', ')}, not ${division.name}.`] : []),
      ...checks[i].inside.map((u) => `${rangeLabel(u.from_date, u.to_date)} is already uploaded (${n(u.articles)} articles) and will be replaced.`),
    ])
    if (ask.length && !window.confirm(`${ask.join('\n')}\n\nContinue?`)) return
    setBusy(true)
    let done = 0
    try {
      for (const [i, f] of files.entries()) {
        const { error: e } = await supabase.rpc('booking_save', {
          p_division: divisionId, p_from: f.from, p_to: f.to, p_file: f.name, p_rows: f.data.rows, p_replace: checks[i].inside.length > 0,
        })
        if (e) throw e
        done += 1
      }
      setToast({ text: `${done} file${done > 1 ? 's' : ''} saved` })
    } catch (e) { setToast({ type: 'err', text: bookingErr(e) }) }
    setFiles((f) => f.slice(done))
    await load()
    setBusy(false)
  }

  const remove = async (u) => {
    if (!window.confirm(`Delete the booking data of ${rangeLabel(u.from_date, u.to_date)} (${n(u.articles)} articles)?`)) return
    const { error: e } = await supabase.from('booking_uploads').delete().eq('id', u.id)
    setToast(e ? { type: 'err', text: bookingErr(e) } : { text: 'Deleted' })
    load()
  }

  return (
    <>
      <BookingHead sub="Upload the booking file with its booking date" chips={[division?.name]} />
      <div className="card filter-card"><DivisionPicker ctx={ctx} /></div>
      {error && <div className="error">{error}</div>}
      {divisionId && !error && (
        <>
          <div className="card">
            <h3><Icon name="upload" size={18} />Upload booking file</h3>
            <p className="muted small">CSV or Excel with office-id, product-name, article-count, postage and total_amount. The file itself has no date, so give the date it covers: normally <b>one day</b>, or a <b>period</b> for a file covering several days or a month.</p>
            <input ref={input} type="file" multiple accept=".csv,.xlsx" aria-label="Choose booking files" disabled={busy} onChange={(e) => choose(e.target.files)} />
            {files.map((f, i) => {
              const c = checks[i]
              return (
                <div key={f.id} className="subcard">
                  <div className="row between wrap gap">
                    <b className="booking-file">{f.name}</b>
                    <button className="btn sm" disabled={busy} onClick={() => setFiles((l) => l.filter((x) => x.id !== f.id))}>Remove</button>
                  </div>
                  {f.data && (
                    <>
                      <div className="muted small">{n(f.data.rows.length)} rows · {n(f.data.offices)} offices · {n(f.data.articles)} articles · ₹{fmtNum(f.data.total_amount)}</div>
                      <div className="row wrap gap booking-dates">
                        <div className="seg small-seg">
                          <button type="button" disabled={busy} className={f.mode === 'day' ? 'on' : ''} onClick={() => patch(f.id, { mode: 'day', to: f.from })}>One day</button>
                          <button type="button" disabled={busy} className={f.mode === 'period' ? 'on' : ''} onClick={() => patch(f.id, { mode: 'period' })}>Period</button>
                        </div>
                        <div className="field">
                          <label htmlFor={`from-${f.id}`}>{f.mode === 'day' ? 'Booking date' : 'From date'}</label>
                          <input id={`from-${f.id}`} type="date" value={f.from} max={todayIST()} disabled={busy}
                            onChange={(e) => patch(f.id, { from: e.target.value, ...(f.mode === 'day' ? { to: e.target.value } : {}) })} />
                        </div>
                        {f.mode === 'period' && (
                          <div className="field">
                            <label htmlFor={`to-${f.id}`}>To date</label>
                            <input id={`to-${f.id}`} type="date" value={f.to} min={f.from} max={todayIST()} disabled={busy} onChange={(e) => patch(f.id, { to: e.target.value })} />
                          </div>
                        )}
                      </div>
                    </>
                  )}
                  {c.stop ? <div className="bad-text small">{c.stop}</div> : (
                    <>
                      <div className="ok-text small">Ready: {rangeLabel(f.from, f.to)} ({daysBetween(f.from, f.to)} day{f.from === f.to ? '' : 's'})</div>
                      {c.inside.length > 0 && <div className="warn-text small">Already uploaded. Saving will replace {c.inside.map((u) => rangeLabel(u.from_date, u.to_date)).join(', ')}.</div>}
                      {c.wrong.length > 0 && <div className="bad-text small">This file is for {c.wrong.join(', ')}, not {division?.name}.</div>}
                    </>
                  )}
                </div>
              )
            })}
            {files.length > 0 && <button className="btn primary" disabled={!ready || busy} onClick={save}>{busy ? 'Saving…' : `Save ${files.length} file${files.length > 1 ? 's' : ''}`}</button>}
          </div>

          <div className="card">
            <h3><Icon name="calendar" size={18} />Uploaded data</h3>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Booking date</th><th className="num">Days</th><th className="num">Articles</th><th className="num">Amount ₹</th><th>File</th><th>Uploaded</th><th /></tr></thead>
                <tbody>
                  {[...(uploads || [])].reverse().map((u) => (
                    <tr key={u.id}>
                      <td className="nowrap"><b>{rangeLabel(u.from_date, u.to_date)}</b></td><td className="num">{daysBetween(u.from_date, u.to_date)}</td>
                      <td className="num">{n(u.articles)}</td><td className="num">{fmtNum(u.total_amount)}</td>
                      <td><span className="clip" title={u.file_name}>{u.file_name}</span></td><td className="nowrap">{fmtTime(u.created_at)}</td>
                      <td className="right"><button className="btn sm danger" disabled={busy} onClick={() => remove(u)} aria-label={`Delete ${rangeLabel(u.from_date, u.to_date)}`}>Delete</button></td>
                    </tr>
                  ))}
                  {!uploads?.length && <tr><td colSpan={7} className="muted center-text">{uploads ? 'Nothing uploaded yet.' : 'Loading…'}</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
      <Toast msg={toast} onClose={() => setToast(null)} />
    </>
  )
}
