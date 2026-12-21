import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { readFrame, readPhoto } from '../../barcode'
import { articleProblem } from '../../missent'

const cameraError = (e) => ({
  NotAllowedError: 'The camera is not allowed. Allow the camera for this site in the phone settings, or use "Take a photo" below.',
  NotFoundError: 'No camera was found on this device. Type the number, or use a barcode scanner.',
  NotReadableError: 'The camera is being used by another app. Close it and try again.',
}[e?.name] || 'The camera could not be opened. Use "Take a photo" below, or type the number.')

// Phone camera scanning. Stays open, so many articles can be scanned one after another.
// taken: numbers already in the form or saved; onScan(number) adds one.
export default function ScanArticles({ taken, onScan, onClose }) {
  const video = useRef(null)
  const track = useRef(null)
  const latest = useRef({})
  latest.current = { taken, onScan }
  const done = useRef(new Set())
  const [added, setAdded] = useState([])
  const [note, setNote] = useState(null) // { ok, text }
  const [error, setError] = useState('')
  const [live, setLive] = useState(false)
  const [torch, setTorch] = useState(null) // null = the phone has no light we can switch
  const [busy, setBusy] = useState(false)

  // Returns true when the text was a correct article number.
  const accept = (no) => {
    if (done.current.has(no)) return true
    const problem = articleProblem(no)
    if (problem) { setNote({ text: `${no} ${problem}` }); return false }
    if (latest.current.taken.has(no)) { setNote({ text: `${no} is already entered` }); return true }
    done.current.add(no)
    latest.current.onScan(no)
    setAdded((l) => [...l, no])
    setNote({ ok: true, text: `${no} added` })
    navigator.vibrate?.(80)
    return true
  }

  useEffect(() => {
    let on = true, stream, frame = 0, recent = []
    const loop = async () => {
      while (on) {
        try {
          const found = await readFrame(video.current, frame++)
          if (!on) return
          // Needs the same text in two frames: a blurred frame can give a wrong reading once.
          for (const text of new Set(found)) if (recent.flat().includes(text)) accept(text)
          recent = [...recent.slice(-9), found]
        } catch (e) { if (on) setError(`The barcode reader could not start: ${e?.message || e}`); return }
        await new Promise((r) => setTimeout(r, 60))
      }
    }
    const start = async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('no camera')
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } } })
        if (!on) { stream.getTracks().forEach((t) => t.stop()); return }
        track.current = stream.getVideoTracks()[0]
        video.current.srcObject = stream
        await video.current.play()
        if (!on) return
        setLive(true)
        if (track.current.getCapabilities?.().torch) setTorch(false)
        loop()
      } catch (e) { if (on) setError(cameraError(e)) }
    }
    start()
    const esc = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', esc)
    return () => { on = false; stream?.getTracks().forEach((t) => t.stop()); window.removeEventListener('keydown', esc) }
  }, [])

  const light = async () => {
    try { await track.current.applyConstraints({ advanced: [{ torch: !torch }] }); setTorch(!torch) } catch { setTorch(null) }
  }
  const photo = async (e) => {
    const file = e.target.files[0]
    e.target.value = ''
    if (!file) return
    setBusy(true); setNote(null)
    try {
      const found = await readPhoto(file, (t) => !articleProblem(t))
      if (!found.length) setNote({ text: 'No barcode could be read. Hold the phone straight above the label, closer, in good light.' })
      found.forEach(accept)
    } catch { setNote({ text: 'This photo could not be opened. Try again.' }) }
    setBusy(false)
  }

  return createPortal(
    <div className="modal-bg">
      <div className="card modal missent-scan" role="dialog" aria-modal="true" aria-label="Scan articles">
        <div className="row between gap">
          <h3 style={{ margin: 0 }}>Scan articles</h3>
          <button type="button" className="btn sm" onClick={onClose} autoFocus>Close</button>
        </div>
        {error ? <div className="error" role="alert">{error}</div> : (
          <div className="missent-cam">
            <video ref={video} playsInline muted />
            <span className="missent-aim" />
            {!live && <p>Opening the camera…</p>}
          </div>
        )}
        <p className={note?.ok ? 'ok-text' : note ? 'bad-text' : 'muted small'} role="status">
          {busy ? 'Reading the photo…' : note ? `${note.ok ? '✓ ' : ''}${note.text}` : error ? '' : 'Hold the barcode inside the box. You can scan many articles one after another.'}
        </p>
        {added.length > 0 && <div className="small missent-scanned"><b>Scanned ({added.length}):</b> {added.join(', ')}</div>}
        <div className="row wrap gap">
          {torch !== null && <button type="button" className="btn" onClick={light}>{torch ? 'Light off' : 'Light on'}</button>}
          <label className="btn missent-photo">Take a photo<input type="file" accept="image/*" capture="environment" disabled={busy} onChange={photo} /></label>
          <button type="button" className="btn primary" onClick={onClose}>{added.length ? `Done (${added.length})` : 'Done'}</button>
        </div>
      </div>
    </div>, document.body)
}
