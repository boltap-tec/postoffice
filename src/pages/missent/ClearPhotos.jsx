import { useState } from 'react'
import Icon from '../../components/Icon'
import { rangeLabel } from '../../components/AadharPerf'
import { todayIST } from '../../utils'
import { missentErr } from '../../missent'
import { findPhotos, clearPhotos } from './photos'

const mb = (files) => `${(files.reduce((a, f) => a + f.size, 0) / 1048576).toFixed(1)} MB`
const n = (v) => v.toLocaleString('en-IN')

// Asked before every clearing, so photos are not deleted by mistake. It is readable in the app's code:
// what really stops other users is the superadmin check in the database (missent_photo_can).
const CLEAR_PASSWORD = 'arul'

// Superadmin only: delete article photos of a period to free storage. The article entries stay.
export default function ClearPhotos({ division, onDone }) {
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [all, setAll] = useState(false)
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState('')
  const [note, setNote] = useState(null)
  const ready = from && to && from <= to && password

  const clear = async (e) => {
    e.preventDefault()
    if (!ready || busy) return
    setPassword('')
    if (password !== CLEAR_PASSWORD) return setNote({ bad: true, text: 'Wrong password. No photos were deleted.' })
    const div = all ? '' : division.id
    setNote(null); setBusy('Counting the photos…')
    try {
      const files = await findPhotos(from, to, div)
      if (!files.length) setNote({ text: `No photos for ${rangeLabel(from, to)}.` })
      else if (window.confirm(`Delete ${n(files.length)} photo(s), ${mb(files)}, of ${all ? 'ALL divisions' : division.name} for ${rangeLabel(from, to)}?\n\nThis cannot be undone. The article entries are not deleted.`)) {
        const done = await clearPhotos(files, from, to, div, (d) => setBusy(`Deleting… ${n(d)} of ${n(files.length)}`))
        setNote(done === files.length ? { ok: true, text: `${n(done)} photo(s) deleted, ${mb(files)} freed.` } : { bad: true, text: `Only ${n(done)} of ${n(files.length)} photos were deleted. Try again.` })
        onDone()
      }
    } catch (e) { setNote({ bad: true, text: missentErr(e) }); onDone() }
    setBusy('')
  }

  return (
    <div className="card">
      <h3><Icon name="trash" size={18} />Clear article photos</h3>
      <p className="muted small">Deletes only the photos of the selected entry dates, to free storage space. Article numbers, offices and reasons stay in the reports. Only the superadmin can see this, and the clearing password is asked every time.</p>
      <form className="row wrap gap" style={{ alignItems: 'flex-end' }} onSubmit={clear}>
        <div className="field" style={{ margin: 0 }}><label htmlFor="clear-from">From date</label><input id="clear-from" type="date" value={from} max={to || todayIST()} disabled={!!busy} onChange={(e) => setFrom(e.target.value)} /></div>
        <div className="field" style={{ margin: 0 }}><label htmlFor="clear-to">To date</label><input id="clear-to" type="date" value={to} min={from} max={todayIST()} disabled={!!busy} onChange={(e) => setTo(e.target.value)} /></div>
        <div className="field" style={{ margin: 0 }}>
          <label htmlFor="clear-div">Division</label>
          <select id="clear-div" value={all ? 'all' : ''} disabled={!!busy} onChange={(e) => setAll(e.target.value === 'all')}><option value="">{division.name}</option><option value="all">All divisions</option></select>
        </div>
        <div className="field" style={{ margin: 0 }}><label htmlFor="clear-password">Clearing password</label><input id="clear-password" type="password" autoComplete="new-password" value={password} disabled={!!busy} onChange={(e) => setPassword(e.target.value)} /></div>
        <button className="btn danger" disabled={!ready || !!busy}>Clear photos</button>
      </form>
      {(busy || note) && <p role="status" className={busy ? 'muted' : note.ok ? 'ok-text' : note.bad ? 'bad-text' : 'muted'}>{busy || note.text}</p>}
    </div>
  )
}
