import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../supabase'
import { useAuth } from '../auth'
import { copyText, divisionLink, errMsg } from '../utils'
import Toast from '../components/Toast'

const MODULE_LINKS = { aadhar: '/aadhar', stock: '/stock' }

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
      <h3>Office update link — {division.name}</h3>
      <p className="muted small">Share this with all offices in the division. They pick their office and enter today's New / MBU / Other count. No login needed.</p>
      <div className="linkbox"><a href={link} target="_blank" rel="noreferrer">{link}</a></div>
      <div className="row wrap gap">
        <button className="btn" onClick={async () => { await copyText(link); onToast({ text: 'Link copied' }) }}>Copy link</button>
        <a className="btn" href={`https://wa.me/?text=${encodeURIComponent(share)}`} target="_blank" rel="noreferrer">Share on WhatsApp</a>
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
  const { profile, isSuper } = useAuth()
  const [modules, setModules] = useState([])
  const [toast, setToast] = useState(null)

  useEffect(() => {
    supabase.from('modules').select('*').order('sort').then(({ data }) => setModules(data || []))
  }, [])

  return (
    <>
      <h2>Welcome{profile.full_name ? `, ${profile.full_name}` : ''}</h2>
      {!isSuper && !profile.division_id && (
        <div className="card warn">Your account has no division yet. Ask the superadmin to assign one.</div>
      )}
      <div className="tiles">
        {modules.map((m) => {
          const to = MODULE_LINKS[m.key]
          const body = (
            <>
              <div className="tile-title">{m.name}</div>
              <div className="muted small">{m.description}</div>
              {!m.enabled && <span className="badge grey">Coming soon</span>}
            </>
          )
          return m.enabled && to
            ? <Link key={m.key} to={to} className="tile">{body}</Link>
            : <div key={m.key} className="tile disabled">{body}</div>
        })}
        {/* Report-only tool: not a database module, so it is listed here directly. */}
        <Link to="/mmu" className="tile">
          <div className="tile-title">MMU Report</div>
          <div className="muted small">Daily MMU, D+0, Bottom 15 and Delivery Performance reports from the day's downloads</div>
        </Link>
      </div>
      {!isSuper && profile.divisions && <DivisionLinkCard division={profile.divisions} onToast={setToast} />}
      {isSuper && (
        <div className="card">
          <h3>Superadmin</h3>
          <p className="muted">Create divisions, assign one admin per division and get each division's office link from <Link to="/divisions">Divisions &amp; Admins</Link>.</p>
        </div>
      )}
      <Toast msg={toast} onClose={() => setToast(null)} />
    </>
  )
}
