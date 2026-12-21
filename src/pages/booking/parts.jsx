import { NavLink } from 'react-router-dom'
import { supabase } from '../../supabase'
import { useCanEdit } from '../../auth'
import { fetchAll, errMsg } from '../../utils'
import Icon from '../../components/Icon'
import './booking.css'

const TABS = [['', 'Overview', 'chart'], ['products', 'Products', 'tag'], ['offices', 'Offices', 'office'], ['nil', 'Nil & low booking', 'alert'], ['payments', 'Digital payments', 'rupee'], ['upload', 'Upload data', 'upload', true]]

export function BookingHead({ sub, chips = [] }) {
  const canEdit = useCanEdit()
  return (
    <>
      <section className="hero booking-hero">
        <div className="row gap" style={{ gap: 14 }}>
          <div className="hero-icon"><Icon name="mail" size={26} /></div>
          <div><h2>Booking Analysis</h2><div className="hero-sub">{sub}</div></div>
        </div>
        {chips.filter(Boolean).length > 0 && <div className="hero-chips">{chips.filter(Boolean).map((c) => <span key={c} className="hero-chip">{c}</span>)}</div>}
      </section>
      <div className="seg wrap-seg booking-tabs no-print">
        {TABS.filter((t) => !t[3] || canEdit).map(([p, label, icon]) => (
          <NavLink key={p} to={`/booking${p && `/${p}`}`} end className={({ isActive }) => (isActive ? 'on' : '')}><Icon name={icon} size={15} />{label}</NavLink>
        ))}
      </div>
    </>
  )
}

export const loadUploads = (divisionId) => fetchAll(() => supabase.from('booking_uploads').select('*').eq('division_id', divisionId).order('from_date').order('id'))

export const bookingErr = (e) => (['PGRST205', 'PGRST202', '42P01', '42883'].includes(e?.code)
  ? 'Booking Analysis is not set up in the database yet. Run supabase/booking-analysis.sql once in Supabase → SQL Editor.' : errMsg(e))
