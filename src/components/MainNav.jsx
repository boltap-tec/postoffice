import { useEffect, useRef, useState } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import Icon from './Icon'

// One entry: { to, label, icon, end?, module?, hint? }. An entry with `items` is a drop-down group.
const MENU = [
  { to: '/', label: 'Home', icon: 'home', end: true },
  { key: 'offices', label: 'Offices', icon: 'office', tone: 'blue', items: [
    { to: '/offices', label: 'Office Details', icon: 'office', hint: 'Codes, contacts and staff' },
    { to: '/map', label: 'Map', icon: 'map', hint: 'Offices on the map, for visits' },
    { to: '/area', label: 'Area Directory', icon: 'pin', module: 'area', hint: 'Areas and streets of each office' },
  ] },
  { key: 'aadhaar', label: 'Aadhaar', icon: 'id', tone: 'red', items: [
    { to: '/aadhar', label: 'Dashboard', icon: 'chart', end: true, module: 'aadhar', hint: 'Performance at a glance' },
    { to: '/aadhar/report', label: 'Report', icon: 'report', module: 'aadhar', hint: 'Office-wise figures' },
    { to: '/aadhar/upload', label: 'Daily Upload', icon: 'upload', module: 'aadhar', hint: 'New, MBU and other for a day' },
    { to: '/aadhar/targets', label: 'Targets', icon: 'tasks', module: 'aadhar', hint: 'Targets and achievement' },
  ] },
  { key: 'stores', label: 'Stock & IT', icon: 'box', tone: 'orange', items: [
    { to: '/stock', label: 'Stock Branch', icon: 'box', module: 'stock', hint: 'Purchases, indents and stock' },
    { to: '/it', label: 'IT Asset Desk', icon: 'cpu', module: 'system_admin', hint: 'Systems, service and transfers' },
  ] },
  { key: 'reports', label: 'Reports', icon: 'report', tone: 'teal', items: [
    { to: '/booking', label: 'Booking Analysis', icon: 'mail', module: 'booking', hint: 'Booking by office and product' },
    { to: '/mmu', label: 'MMU Report', icon: 'truck', hint: 'Daily MMU, D+0 and delivery' },
  ] },
  { to: '/ccc', label: 'Complaints & RTI', icon: 'alert', module: 'ccc' },
  { key: 'admin', label: 'Admin', icon: 'users', tone: 'violet', items: [
    { to: '/divisions', label: 'Divisions & Admins', icon: 'office', need: 'super', hint: 'Divisions and their admins' },
    { to: '/users', label: 'Users & Access', icon: 'key', need: 'users', hint: 'Logins and module rights' },
  ] },
]

const PANEL_WIDTH = 290

const isAt = (path, { to, end }) => path === to || (!end && path.startsWith(to + '/'))

export default function MainNav({ isSuper, canManageUsers, canView }) {
  const { pathname } = useLocation()
  const [open, setOpen] = useState(null) // { key, left }
  const navRef = useRef(null)
  const panelRef = useRef(null)
  const byKeyboard = useRef(false)

  const allowed = (i) => (!i.module || canView(i.module)) && (i.need !== 'super' || isSuper) && (i.need !== 'users' || canManageUsers)
  const group = open && MENU.find((m) => m.key === open.key)

  useEffect(() => { setOpen(null) }, [pathname])

  useEffect(() => {
    if (!open) return
    if (byKeyboard.current) panelRef.current?.querySelector('a')?.focus()
    const outside = (e) => { if (!navRef.current?.contains(e.target)) setOpen(null) }
    const onKey = (e) => {
      if (e.key !== 'Escape') return
      navRef.current?.querySelector(`[data-group="${open.key}"]`)?.focus()
      setOpen(null)
    }
    const close = () => setOpen(null)
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    document.addEventListener('keydown', onKey)
    window.addEventListener('resize', close)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('resize', close)
    }
  }, [open])

  // The panel sits outside the scrolling row (which would clip it), so it is placed under its button here.
  const toggle = (key) => (e) => {
    if (open?.key === key) { setOpen(null); return }
    byKeyboard.current = e.detail === 0
    const nav = navRef.current.getBoundingClientRect()
    const left = e.currentTarget.getBoundingClientRect().left - nav.left
    setOpen({ key, left: Math.max(8, Math.min(left, nav.width - PANEL_WIDTH - 8)) })
  }

  return (
    <nav className="nav no-print" ref={navRef} aria-label="Main menu">
      <div className="nav-row" onScroll={() => open && setOpen(null)}>
        {MENU.map((m) => {
          const items = (m.items || [m]).filter(allowed)
          if (!items.length) return null
          // A group with a single screen for this user is just a link to that screen.
          if (items.length === 1) {
            const [i] = items
            const label = m.key === 'aadhaar' ? `Aadhaar ${i.label}` : i.label
            return <NavLink key={i.to} to={i.to} end={i.end} className="nav-btn"><Icon name={i.icon} size={17} />{label}</NavLink>
          }
          const expanded = open?.key === m.key
          return (
            <button key={m.key} type="button" data-group={m.key} aria-expanded={expanded} onClick={toggle(m.key)}
              className={`nav-btn${items.some((i) => isAt(pathname, i)) ? ' active' : ''}${expanded ? ' open' : ''}`}>
              <Icon name={m.icon} size={17} />{m.label}<Icon name="chevron" size={14} className="nav-caret" />
            </button>
          )
        })}
      </div>
      {group && (
        <div key={group.key} className={`nav-panel ${group.tone}`} ref={panelRef} style={{ left: open.left, width: PANEL_WIDTH }}>
          {group.items.filter(allowed).map((i) => (
            <NavLink key={i.to} to={i.to} end={i.end} onClick={() => setOpen(null)}>
              <span className="nav-ico"><Icon name={i.icon} size={18} /></span>
              <span><b>{i.label}</b><small>{i.hint}</small></span>
            </NavLink>
          ))}
        </div>
      )}
    </nav>
  )
}
