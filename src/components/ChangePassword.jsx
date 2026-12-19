import { useState } from 'react'
import { useAuth } from '../auth'
import { errMsg } from '../utils'

// Any logged-in user changes their own password. The current one is asked so that
// someone who finds the portal left open cannot lock the owner out.
export default function ChangePassword({ onClose, onDone }) {
  const { profile, changePassword } = useAuth()
  const [f, setF] = useState({ current: '', next: '', again: '' })
  const [show, setShow] = useState(false)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (e) => {
    e.preventDefault()
    setErr('')
    if (!f.current) return setErr('Enter your current password')
    if (f.next.length < 6) return setErr('New password must be at least 6 characters')
    if (f.next === f.current) return setErr('New password must be different from the current one')
    if (f.next !== f.again) return setErr('The two new passwords do not match')
    setBusy(true)
    try { await changePassword(f.current, f.next); onDone() } catch (e2) { setErr(errMsg(e2)); setBusy(false) }
  }

  const field = (key, label, autoComplete) => (
    <div className="field">
      <label htmlFor={`cp-${key}`}>{label}</label>
      <input id={`cp-${key}`} type={show ? 'text' : 'password'} autoComplete={autoComplete} autoFocus={key === 'current'}
        value={f[key]} onChange={(e) => setF({ ...f, [key]: e.target.value })} />
    </div>
  )

  return (
    // Above the map's own overlays (z-index up to 1000).
    <div className="modal-bg no-print" style={{ zIndex: 1100 }}>
      <form className="card modal" onSubmit={submit}>
        <h3>Change my password</h3>
        {/* Lets the browser's password manager update the right login. */}
        <input type="text" name="username" autoComplete="username" value={profile.mobile || ''} readOnly hidden />
        {field('current', 'Current password', 'current-password')}
        {field('next', 'New password (at least 6 characters)', 'new-password')}
        {field('again', 'New password again', 'new-password')}
        <label className="small" style={{ display: 'flex', alignItems: 'center', gap: 8 }}><input type="checkbox" style={{ width: 'auto', margin: 0 }} checked={show} onChange={(e) => setShow(e.target.checked)} />Show passwords</label>
        <p className="muted small">Your other phones and computers will be logged out. Forgot your current password? Ask your admin to reset it.</p>
        {err && <div className="error" role="alert">{err}</div>}
        <div className="row gap">
          <button className="btn primary" disabled={busy}>{busy ? 'Saving…' : 'Change password'}</button>
          <button type="button" className="btn" onClick={onClose} disabled={busy}>Cancel</button>
        </div>
      </form>
    </div>
  )
}
