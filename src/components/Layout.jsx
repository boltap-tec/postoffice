import { NavLink } from 'react-router-dom'
import { useAuth } from '../auth'

export default function Layout({ children }) {
  const { profile, isSuper, signOut } = useAuth()
  return (
    <div className="app">
      <header className="topbar no-print">
        <div className="brand">
          <img src="/icon.svg" alt="" width="28" height="28" />
          <span>PO Division Portal</span>
        </div>
        <div className="who">
          <span className="who-name">{profile.full_name || profile.mobile}</span>
          <span className="badge">{isSuper ? 'Superadmin' : profile.divisions?.name || 'No division'}</span>
          <button className="btn ghost sm" onClick={signOut}>Logout</button>
        </div>
      </header>
      <nav className="nav no-print">
        <NavLink to="/" end>Home</NavLink>
        <NavLink to="/offices">Office Details</NavLink>
        <NavLink to="/aadhar" end>Aadhaar Dashboard</NavLink>
        <NavLink to="/aadhar/report">Aadhaar Report</NavLink>
        <NavLink to="/stock">Stock Branch</NavLink>
        <NavLink to="/mmu">MMU Report</NavLink>
        {isSuper && <NavLink to="/divisions">Divisions &amp; Admins</NavLink>}
      </nav>
      <main className="main">{children}</main>
    </div>
  )
}
