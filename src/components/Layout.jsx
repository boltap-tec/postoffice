import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth'
import Icon from './Icon'
import MainNav from './MainNav'
import Toast from './Toast'
import ChangePassword from './ChangePassword'

function initials(name) {
  return (name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase()
}

export default function Layout({ children }) {
  const { profile, isSuper, signOut, canView, canManageUsers, roleLabel } = useAuth()
  const [pwOpen, setPwOpen] = useState(false)
  const [toast, setToast] = useState(null)
  const name = profile.full_name || profile.mobile
  const role = isSuper ? 'Superadmin' : `${roleLabel} · ${profile.divisions?.name || 'No division'}`
  const logout = () => { if (window.confirm('Log out of the portal?')) signOut() }
  return (
    <div className="app">
      <header className="topbar no-print">
        <Link to="/" className="brand">
          <img src="/icon.svg" alt="" width="32" height="32" />
          <span className="brand-text">
            <span>PO Division Portal</span>
            <span className="brand-sub">Division operations</span>
          </span>
        </Link>
        <div className="who">
          <div className="who-text">
            <span className="who-name">{name}</span>
            <span className="who-role">{role}</span>
          </div>
          <span className="avatar" title={`${name} · ${role}`}>{initials(profile.full_name || 'U')}</span>
          <button className="btn ghost sm" onClick={() => setPwOpen(true)} title="Change my password" aria-label="Change my password"><Icon name="key" size={16} />Password</button>
          <button className="btn ghost sm" onClick={logout} title="Logout" aria-label="Logout"><Icon name="logout" size={16} /><span className="hide-sm">Logout</span></button>
        </div>
      </header>
      <MainNav isSuper={isSuper} canManageUsers={canManageUsers} canView={canView} />
      <main className="main">{children}</main>
      {pwOpen && <ChangePassword onClose={() => setPwOpen(false)} onDone={() => { setPwOpen(false); setToast({ text: 'Your password is changed' }) }} />}
      <Toast msg={toast} onClose={() => setToast(null)} />
    </div>
  )
}
