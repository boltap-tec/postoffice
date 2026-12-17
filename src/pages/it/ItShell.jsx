import { useEffect, useState } from 'react'
import { Link, NavLink, useLocation } from 'react-router-dom'
import { useActiveDivision } from '../../hooks'
import DivisionPicker from '../../components/DivisionPicker'
import Icon from '../../components/Icon'
import { IT_GROUPS, EDIT_ONLY } from './menu'
import { useCanEdit } from '../../auth'
import './it.css'

// Frame for every IT Asset Desk screen: grouped side menu, breadcrumb and division choice.
export default function ItShell({ title, actions, children }) {
  const ctx = useActiveDivision()
  const canEdit = useCanEdit()
  const [open, setOpen] = useState(false)
  const { pathname } = useLocation()
  useEffect(() => { setOpen(false) }, [pathname])

  return (
    <div className="it">
      <div className="crumbs">
        <Link to="/">Home</Link><span>›</span>
        {title ? <><Link to="/it">IT Asset Desk</Link><span>›</span><b>{title}</b></> : <b>IT Asset Desk</b>}
      </div>
      <div className="it-layout">
        <aside className={`it-side no-print ${open ? 'open' : ''}`}>
          <button className="btn it-side-toggle" onClick={() => setOpen(!open)} aria-expanded={open}>
            <span className="row gap"><Icon name="menu" size={18} />IT menu</span><span>{open ? '▲' : '▼'}</span>
          </button>
          <nav className="it-nav" aria-label="IT Asset Desk menu">
            <NavLink to="/it" end className="top"><Icon name="home" size={18} />Dashboard</NavLink>
            <NavLink to="/it/tasks" className="top"><Icon name="tasks" size={18} />Work to be done</NavLink>
            {IT_GROUPS.map((g) => (
              <div key={g.key} className={`it-nav-group tone-${g.tone}-v`}>
                <div className="it-nav-title"><Icon name={g.icon} size={15} />{g.title}</div>
                {g.items.filter(([to]) => canEdit || !EDIT_ONLY.includes(to)).map(([to, label]) => <NavLink key={to} to={to} end>{label}</NavLink>)}
              </div>
            ))}
          </nav>
        </aside>
        <div className="it-content">
          <div className="row between wrap gap no-print" style={{ alignItems: 'flex-end', marginBottom: 12 }}>
            <DivisionPicker ctx={ctx} />
            <div className="row wrap gap">{!canEdit && <span className="pill ok" title="You can see this module but not change it">View only</span>}{ctx.divisionId && actions}</div>
          </div>
          {ctx.divisionId
            ? children(ctx.divisionId, ctx.division)
            : <p className="muted">{ctx.canPick ? 'Select a division.' : 'Your account has no division yet.'}</p>}
        </div>
      </div>
    </div>
  )
}
