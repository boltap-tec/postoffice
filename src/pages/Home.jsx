import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../supabase'
import { useAuth } from '../auth'
import { copyText, divisionLink, errMsg } from '../utils'
import Toast from '../components/Toast'
import Icon from '../components/Icon'
import MissentLinkCard from '../components/MissentLinkCard'

const MODULE_LINKS = { aadhar: '/aadhar', stock: '/stock', system_admin: '/it', area: '/area', ccc: '/ccc', booking: '/booking', missent: '/missent', spm: '/spm', posb: '/posb' }
const MODULE_LOOK = { aadhar: ['id', 'tone-blue'], stock: ['box', 'tone-green'], system_admin: ['cpu', 'tone-violet'], area: ['pin', 'tone-amber'], ccc: ['alert', 'tone-rose'], booking: ['mail', 'tone-teal'], missent: ['route', 'tone-violet'], spm: ['tasks', 'tone-green'], posb: ['rupee', 'tone-amber'] }

const QUICK = [
  ['/aadhar/report', 'Aadhaar Report', 'report', 'tone-blue', 'aadhar'],
  ['/aadhar/targets', 'Aadhaar Targets', 'tasks', 'tone-violet', 'aadhar'],
  ['/offices', 'Office Details', 'office', 'tone-amber'],
  ['/stock/indents', 'Sale Indent', 'cart', 'tone-green', 'stock'],
  ['/stock/main', 'Main Stock', 'layers', 'tone-teal', 'stock'],
]

function greeting() {
  const h = Number(new Date().toLocaleString('en-IN', { hour: 'numeric', hour12: false, timeZone: 'Asia/Kolkata' }))
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'
}
const todayLong = () => new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' })

export function DivisionLinkCard({ division, onToast }) {
  const [pin, setPin] = useState('')
  const [savedPin, setSavedPin] = useState('')
  const link = divisionLink(division.slug)

  useEffect(() => {
    supabase.from('division_pins').select('entry_pin').eq('division_id', division.id).maybeSingle()
      .then(({ data }) => { setPin(data?.entry_pin || ''); setSavedPin(data?.entry_pin || '') })
  }, [division.id])

  const savePin = async () => {
    const { error } = await supabase.from('division_pins').upsert({ division_id: division.id, entry_pin: pin.trim() || null })
    if (error) return onToast({ type: 'err', text: errMsg(error) })
    setSavedPin(pin.trim())
    onToast({ text: pin.trim() ? 'PIN saved' : 'PIN removed — link is open without PIN' })
  }
  const share = `${division.name} – daily Aadhaar update link:\n${link}${savedPin ? `\nPIN: ${savedPin}` : ''}`

  return (
    <div className="card">
      <h3><Icon name="link" size={18} />Aadhaar update link — {division.name}</h3>
      <p className="muted small">Share this with all offices in the division. They pick their office and enter today's New / MBU / Other count. No login needed.</p>
      <div className="linkbox"><a href={link} target="_blank" rel="noreferrer">{link}</a></div>
      <div className="row wrap gap">
        <button className="btn" onClick={async () => { await copyText(link); onToast({ text: 'Link copied' }) }}>Copy link</button>
        <a className="btn c-wa" href={`https://wa.me/?text=${encodeURIComponent(share)}`} target="_blank" rel="noreferrer">Share on WhatsApp</a>
      </div>
      <div className="row wrap gap" style={{ marginTop: 12, alignItems: 'flex-end' }}>
        <div className="field" style={{ margin: 0 }}>
          <label>Entry PIN (optional)</label>
          <input value={pin} onChange={(e) => setPin(e.target.value)} placeholder="No PIN" maxLength={12} style={{ width: 140 }} />
        </div>
        <button className="btn" onClick={savePin} disabled={pin.trim() === savedPin}>Save PIN</button>
      </div>
      <p className="muted small">With a PIN, only people who know it can submit entries.</p>
    </div>
  )
}

export default function Home() {
  const { profile, isSuper, canView, levelOf, canManageUsers, roleLabel } = useAuth()
  const [modules, setModules] = useState([])
  const [toast, setToast] = useState(null)

  useEffect(() => {
    supabase.from('modules').select('*').order('sort').then(({ data }) => setModules(data || []))
  }, [])

  return (
    <>
      <section className="hero">
        <div className="hero-sub small">{todayLong()}</div>
        <h2>{greeting()}{profile.full_name ? `, ${profile.full_name}` : ''}</h2>
        <div className="hero-sub">What would you like to work on today?</div>
        <div className="hero-chips">
          <span className="hero-chip"><Icon name="users" size={14} />{roleLabel}</span>
          {profile.divisions?.name && <span className="hero-chip"><Icon name="office" size={14} />{profile.divisions.name}</span>}
        </div>
      </section>
      {!isSuper && !profile.division_id && (
        <div className="card warn">Your account has no division yet. Ask the superadmin to assign one.</div>
      )}
      <div className="section-title">Modules</div>
      <div className="tiles">
        {modules.filter((m) => canView(m.key) || !m.enabled).map((m) => {
          const to = MODULE_LINKS[m.key]
          const [icon, tone] = MODULE_LOOK[m.key] || ['report', '']
          const live = m.enabled && to
          const body = (
            <>
              <span className="icon-badge"><Icon name={icon} size={22} /></span>
              <div className="tile-title">{m.name}</div>
              <div className="muted small">{m.description}</div>
              {!m.enabled && <span><span className="badge grey">Coming soon</span></span>}
              {live && <Icon name="arrow" size={18} className="tile-go" />}
            </>
          )
          return live
            ? <Link key={m.key} to={to} className={`tile ${tone}`}>{body}</Link>
            : <div key={m.key} className={`tile disabled ${tone}`}>{body}</div>
        })}
        {/* Report-only tool: not a database module, so it is listed here directly. */}
        <Link to="/map" className="tile tone-teal">
          <span className="icon-badge"><Icon name="map" size={22} /></span>
          <div className="tile-title">Office Map</div>
          <div className="muted small">Every office on the map: nearest offices, one-tap Google Maps navigation and trip planning</div>
          <Icon name="arrow" size={18} className="tile-go" />
        </Link>
        <Link to="/mmu" className="tile tone-violet">
          <span className="icon-badge"><Icon name="truck" size={22} /></span>
          <div className="tile-title">MMU Report</div>
          <div className="muted small">Daily MMU, D+0, Bottom 15 and Delivery Performance reports from the day's downloads</div>
          <Icon name="arrow" size={18} className="tile-go" />
        </Link>
      </div>
      <div className="section-title">Quick links</div>
      <div className="tiles">
        {QUICK.filter((q) => !q[4] || canView(q[4])).map(([to, label, icon, tone]) => (
          <Link key={to} to={to} className={`tile compact ${tone}`}>
            <span className="icon-badge"><Icon name={icon} size={20} /></span>
            <div className="tile-title">{label}</div>
            <Icon name="arrow" size={18} className="tile-go" />
          </Link>
        ))}
        {canManageUsers && (
          <Link to="/users" className="tile compact">
            <span className="icon-badge"><Icon name="users" size={20} /></span>
            <div className="tile-title">Users &amp; Access</div>
            <Icon name="arrow" size={18} className="tile-go" />
          </Link>
        )}
        {isSuper && (
          <Link to="/divisions" className="tile compact">
            <span className="icon-badge"><Icon name="users" size={20} /></span>
            <div className="tile-title">Divisions &amp; Admins</div>
            <Icon name="arrow" size={18} className="tile-go" />
          </Link>
        )}
      </div>
      {!isSuper && profile.divisions && levelOf('aadhar') >= 3 && <DivisionLinkCard division={profile.divisions} onToast={setToast} />}
      {!isSuper && profile.divisions && levelOf('missent') >= 3 && <MissentLinkCard division={profile.divisions} onToast={setToast} />}
      {isSuper && (
        <div className="card">
          <h3><Icon name="users" size={18} />Superadmin</h3>
          <p className="muted">Create divisions, assign one admin per division and get each division's office link from <Link to="/divisions">Divisions &amp; Admins</Link>. Give staff View / Edit access to single modules from <Link to="/users">Users &amp; Access</Link>.</p>
        </div>
      )}
      <Toast msg={toast} onClose={() => setToast(null)} />
    </>
  )
}
