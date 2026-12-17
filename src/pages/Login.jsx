import { useState } from 'react'
import { Navigate } from 'react-router-dom'
import { useAuth } from '../auth'

export default function Login() {
  const { session, signIn, loading } = useAuth()
  const [mobile, setMobile] = useState('')
  const [password, setPassword] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  if (!loading && session) return <Navigate to="/" replace />

  const submit = async (e) => {
    e.preventDefault()
    setErr('')
    if (!/^\d{10}$/.test(mobile)) return setErr('Enter your 10 digit mobile number')
    setBusy(true)
    try { await signIn(mobile, password) } catch (e2) { setErr(e2.message) } finally { setBusy(false) }
  }

  return (
    <div className="login-wrap">
      <form className="card login" onSubmit={submit}>
        <img src="/icon.svg" alt="" width="56" height="56" />
        <h1>PO Division Portal</h1>
        <p className="muted">Admin login</p>
        <div className="field">
          <label>Mobile number</label>
          <input inputMode="numeric" maxLength={10} value={mobile} autoComplete="username"
            onChange={(e) => setMobile(e.target.value.replace(/\D/g, ''))} placeholder="10 digit mobile" />
        </div>
        <div className="field">
          <label>Password</label>
          <input type="password" value={password} autoComplete="current-password" onChange={(e) => setPassword(e.target.value)} />
        </div>
        {err && <div className="error">{err}</div>}
        <button className="btn primary block" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        <p className="muted small">Office staff do not need to log in — use the division link shared by your admin.</p>
      </form>
    </div>
  )
}
