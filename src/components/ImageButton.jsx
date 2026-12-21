import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { errMsg } from '../utils'
import { reportFiles } from '../reportImage'
import { canShareFiles, shareFiles, inApp } from '../share'
import { saveBlob } from '../mmu/render'

const MAX_SHARE = 10 // browsers and WhatsApp take about this many files at a time

// "Image" button of a report. build() returns the report to draw (see reportImage.js); it runs only when clicked.
export default function ImageButton({ build, file, disabled, label = 'WhatsApp image', className = 'btn sm c-wa' }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" className={className} disabled={disabled} onClick={() => setOpen(true)}>{label}</button>
      {open && createPortal(<ImageDialog build={build} file={file} onClose={() => setOpen(false)} />, document.body)}
    </>
  )
}

// The images are made before Share is pressed: phones allow sharing only straight after a tap.
function ImageDialog({ build, file, onClose }) {
  const [images, setImages] = useState(null) // [{ file, url }]
  const [note, setNote] = useState('')
  const [err, setErr] = useState('')

  useEffect(() => {
    let live = true
    let urls = []
    const name = file.replace(/[^\w.-]+/g, '_')
    Promise.resolve().then(() => reportFiles(build(), name)).then((files) => {
      if (!live) return
      urls = files.map((f) => URL.createObjectURL(f))
      setImages(files.map((f, i) => ({ file: f, url: urls[i] })))
    }).catch((e) => { if (live) setErr(errMsg(e)) })
    return () => { live = false; urls.forEach((u) => URL.revokeObjectURL(u)) }
  }, [])
  useEffect(() => {
    const esc = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [onClose])

  const files = images?.map((i) => i.file) || []
  const parts = []
  for (let i = 0; i < files.length; i += MAX_SHARE) parts.push([i + 1, files.slice(i, i + MAX_SHARE)])
  const sharing = files.length > 0 && canShareFiles(parts[0][1])

  const run = async (fn) => { setErr(''); setNote(''); try { await fn() } catch (e) { setErr(errMsg(e)) } }
  const download = () => run(async () => {
    for (const f of files) { saveBlob(f, f.name); await new Promise((r) => setTimeout(r, 350)) }
    setNote(files.length > 1 ? `${files.length} images downloaded` : 'Image downloaded')
  })
  const copy = (f, i) => run(async () => {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': f })])
    setNote(`${files.length > 1 ? `Image ${i + 1}` : 'Image'} copied. Open the WhatsApp chat and paste (Ctrl + V).`)
  })
  const canCopy = !inApp() && !!navigator.clipboard?.write && typeof ClipboardItem !== 'undefined'

  return (
    <div className="modal-bg no-print" onClick={onClose}>
      <div className="card modal image-modal" role="dialog" aria-modal="true" aria-label="Report image" onClick={(e) => e.stopPropagation()}>
        <div className="row between gap">
          <h3 style={{ margin: 0 }}>Report image{files.length > 1 ? `s (${files.length})` : ''}</h3>
          <button type="button" className="btn sm" onClick={onClose} autoFocus>Close</button>
        </div>
        {files.length > 0 && (
          <div className="row wrap gap image-actions">
            {sharing && parts.map(([from, list]) => (
              <button key={from} type="button" className="btn c-wa" onClick={() => run(() => shareFiles(list, 'Send report'))}>
                {parts.length > 1 ? `Share images ${from} to ${from + list.length - 1}` : 'Share to WhatsApp'}
              </button>
            ))}
            {!inApp() && <button type="button" className="btn" onClick={download}>Download{files.length > 1 ? ' all' : ''}</button>}
            {canCopy && files.length === 1 && <button type="button" className="btn" onClick={() => copy(files[0], 0)}>Copy image</button>}
          </div>
        )}
        {files.length > 0 && !sharing && inApp() && <div className="error warn">This version of the app cannot send images. Install the latest PO Portal APK, or open the website in Chrome.</div>}
        {err && <div className="error">{err}</div>}
        {note && <p className="ok-text small" role="status">{note}</p>}
        <div className="image-pages">
          {!images && !err && <p className="muted center-text">Making the image…</p>}
          {images?.map((im, i) => (
            <figure key={im.url}>
              {canCopy && files.length > 1 && <button type="button" className="btn sm" onClick={() => copy(im.file, i)}>Copy image {i + 1}</button>}
              <img src={im.url} alt={`Report image ${i + 1} of ${images.length}`} />
            </figure>
          ))}
        </div>
      </div>
    </div>
  )
}
