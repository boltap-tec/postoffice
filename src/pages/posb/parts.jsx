import { NavLink } from 'react-router-dom'
import { useCanEdit } from '../../auth'
import { errMsg } from '../../utils'
import Icon from '../../components/Icon'
import './posb.css'

const TABS = [['', 'Performance', 'chart'], ['report', 'Daily report', 'report'], ['targets', 'Targets', 'tasks'], ['upload', 'Upload data', 'upload', true]]

export function PosbHead({ sub, chips = [] }) {
  const canEdit = useCanEdit()
  const list = chips.filter(Boolean)
  return (
    <>
      <section className="hero posb-hero">
        <div className="row gap" style={{ gap: 14 }}>
          <div className="hero-icon"><Icon name="rupee" size={26} /></div>
          <div><h2>POSB</h2><div className="hero-sub">{sub}</div></div>
        </div>
        {list.length > 0 && <div className="hero-chips">{list.map((c) => <span key={c} className="hero-chip">{c}</span>)}</div>}
      </section>
      <div className="seg wrap-seg posb-tabs no-print">
        {TABS.filter((t) => !t[3] || canEdit).map(([p, label, icon]) => (
          <NavLink key={p} to={`/posb${p && `/${p}`}`} end className={({ isActive }) => (isActive ? 'on' : '')}><Icon name={icon} size={15} />{label}</NavLink>
        ))}
      </div>
    </>
  )
}

export const posbErr = (e) => (['PGRST205', 'PGRST202', 'PGRST204', '42P01', '42883', '42703'].includes(e?.code)
  ? 'The POSB module is not set up in the database yet. Run supabase/posb.sql once in Supabase → SQL Editor.' : errMsg(e))
