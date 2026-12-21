import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import Icon from '../../components/Icon'
import { errMsg, fmtDate } from '../../utils'
import { shrinkPhoto, loadPhoto } from './photos'

// Button that opens the phone camera and gives back a small JPEG.
export function TakePhoto({ label, disabled, onPhoto, onError, className = 'btn' }) {
  const [busy, setBusy] = useState(false)
  const pick = async (e) => {
    const file = e.target.files[0]
    e.target.value = ''
    if (!file) return
    setBusy(true)
    try { await onPhoto(await shrinkPhoto(file)) } catch { onError('This photo could not be opened. Take it again.') }
    setBusy(false)
  }
  return (
    <label className={`${className} missent-photo`}>
      <Icon name="camera" size={16} />{busy ? 'Please wait…' : label}
      <input type="file" accept="image/*" capture="environment" disabled={disabled || busy} onChange={pick} />
    </label>
  )
}

function useUrl(blob) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    if (!blob) { setUrl(''); return }
    const u = URL.createObjectURL(blob)
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [blob])
  return url
}

// Optional photo of an article that is being entered; uploaded when the article is saved.
export default function PhotoField({ photo, disabled, onChange }) {
  const url = useUrl(photo)
  const [err, setErr] = useState('')
  return (
    <div className="field">
      <label>Photo of the article <span className="muted small">(optional)</span></label>
      <div className="row wrap gap">
        {url && <img className="missent-thumb" src={url} alt="Article" />}
        <TakePhoto label={photo ? 'Take again' : 'Take photo'} disabled={disabled} onPhoto={(b) => { setErr(''); onChange(b) }} onError={setErr} />
        {photo && <button type="button" className="btn" disabled={disabled} onClick={() => onChange(null)}>Remove photo</button>}
      </div>
      {err && <div className="bad-text small">{err}</div>}
    </div>
  )
}

// Saved photo shown to division users. article: row of missent_articles.
export function PhotoView({ article, office, onClose }) {
  const [blob, setBlob] = useState(null)
  const [err, setErr] = useState('')
  const url = useUrl(blob)
  useEffect(() => {
    let on = true
    loadPhoto(article).then((b) => { if (on) setBlob(b) }).catch((e) => { if (on) setErr(`The photo could not be loaded. ${errMsg(e)}`) })
    const esc = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', esc)
    return () => { on = false; window.removeEventListener('keydown', esc) }
  }, [article.id])
  return createPortal(
    <div className="modal-bg" onClick={onClose}>
      <div className="card modal image-modal" role="dialog" aria-modal="true" aria-label={`Photo of ${article.article_no}`} onClick={(e) => e.stopPropagation()}>
        <div className="row between gap">
          <h3 style={{ margin: 0 }}>{article.article_no}</h3>
          <button type="button" className="btn sm" onClick={onClose} autoFocus>Close</button>
        </div>
        <p className="muted small">{office} · {fmtDate(article.entry_date)} · to {article.to_office} {article.to_pincode}</p>
        {err ? <div className="error">{err}</div> : url
          ? <><div className="missent-full"><img src={url} alt={`Article ${article.article_no}`} /></div><a className="btn" href={url} download={`${article.article_no}.jpg`}>Download</a></>
          : <p className="muted center-text">Loading the photo…</p>}
      </div>
    </div>, document.body)
}
