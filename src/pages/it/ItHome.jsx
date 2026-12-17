import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { supabase } from '../../supabase'
import { fetchAll, errMsg } from '../../utils'
import Icon from '../../components/Icon'
import ItShell from './ItShell'
import { IT_GROUPS, QUICK_ACTIONS, EDIT_ONLY } from './menu'
import { useCanEdit } from '../../auth'
import { assetKinder, daysSince } from './data'

const count = (table, divisionId, f = (q) => q) =>
  f(supabase.from(table).select('id', { count: 'exact', head: true }).eq('division_id', divisionId)).then(({ count: c, error }) => {
    if (error) throw error
    return c || 0
  })

function useDashboard(divisionId) {
  const [d, setD] = useState(null)
  const [err, setErr] = useState(null)
  useEffect(() => {
    setD(null); setErr(null)
    ;(async () => {
      const [assets, statuses, reqs, kitsDown, netDown, issues, tasks, updates] = await Promise.all([
        fetchAll(() => supabase.from('it_assets').select('id, status, office_name').eq('division_id', divisionId).order('id')),
        fetchAll(() => supabase.from('it_statuses').select('name, kind').eq('division_id', divisionId).order('name')),
        count('it_requirements', divisionId, (q) => q.eq('status', 'Pending')),
        count('it_aadhaar_kits', divisionId, (q) => q.or('working_status.eq.Not_Working,camera.eq.Not_Working,iris.eq.Not_Working,printer.eq.Not_Working,link_4g.eq.Not_Working')),
        count('it_network', divisionId, (q) => q.eq('network_condition', 'Not_Working')),
        count('it_issues', divisionId, (q) => q.eq('status', 'Open')),
        count('it_tasks', divisionId, (q) => q.eq('status', 'Not_Completed')),
        fetchAll(() => supabase.from('it_office_updates').select('office_name, last_updated').eq('division_id', divisionId).order('office_name')),
      ])
      const kind = assetKinder(statuses)
      const by = { working: 0, faulty: 0, stock: 0, condemned: 0, other: 0 }
      assets.forEach((a) => { by[kind(a.status, a.office_name)]++ })
      const overdue = updates.filter((u) => daysSince(u.last_updated) > 30).length
      setD({ total: assets.length, ...by, reqs, kitsDown, netDown, issues, tasks, overdue })
    })().catch((e) => setErr(errMsg(e)))
  }, [divisionId])
  return { d, err }
}

function Dashboard({ divisionId }) {
  const canEdit = useCanEdit()
  const allowed = (to) => canEdit || !EDIT_ONLY.includes(to)
  const nav = useNavigate()
  const [q, setQ] = useState('')
  const { d, err } = useDashboard(divisionId)
  const attention = d ? [
    [d.faulty, 'asset(s) faulty / under repair', '/it/assets?kind=faulty', 'bad'],
    [d.kitsDown, 'Aadhaar kit(s) with a fault', '/it/aadhaar', 'bad'],
    [d.netDown, 'office(s) with network down', '/it/network', 'bad'],
    [d.issues, 'open technical issue(s)', '/it/issues', 'warn'],
    [d.overdue, 'office(s) not updated for 30+ days', '/it/updates', 'warn'],
    [d.reqs, 'pending requirement(s)', '/it/requirements', 'warn'],
    [d.tasks, 'task(s) to be done', '/it/tasks', 'warn'],
  ].filter(([n]) => n > 0) : []

  return (
    <>
      <form className="it-search" onSubmit={(e) => { e.preventDefault(); nav(`/it/assets${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ''}`) }}>
        <Icon name="search" size={20} />
        <label htmlFor="it-q" className="sr-only" style={{ position: 'absolute', left: -9999 }}>Search assets</label>
        <input id="it-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search serial no, office, make or model…" />
        <button className="btn primary sm">Search</button>
      </form>

      {err && <div className="error">{err.includes('it_') ? 'The IT tables are not set up yet. Run supabase/it-inventory.sql in Supabase first.' : err}</div>}

      <div className="stats">
        <Link to="/it/assets" className="stat info click" style={{ textDecoration: 'none', color: 'inherit' }}><div className="stat-label">Total assets</div><div className="stat-value">{d ? d.total : '…'}</div></Link>
        <Link to="/it/assets?kind=working" className="stat ok click" style={{ textDecoration: 'none', color: 'inherit' }}><div className="stat-label">Working</div><div className="stat-value">{d ? d.working : '…'}</div></Link>
        <Link to="/it/assets?kind=faulty" className="stat bad click" style={{ textDecoration: 'none', color: 'inherit' }}><div className="stat-label">Faulty / repair</div><div className="stat-value">{d ? d.faulty : '…'}</div></Link>
        <Link to="/it/stock" className="stat teal click" style={{ textDecoration: 'none', color: 'inherit' }}><div className="stat-label">In stock / spare</div><div className="stat-value">{d ? d.stock : '…'}</div></Link>
      </div>

      <div className="it-quick">
        {QUICK_ACTIONS.filter(([to]) => allowed(to)).map(([to, label, icon, tone]) => (
          <Link key={to} to={to} className={`it-qa tone-${tone}-v`}><span className="it-badge"><Icon name={icon} size={20} /></span>{label}</Link>
        ))}
      </div>

      {d && (
        <>
          <div className="section-title"><Icon name="alert" size={15} />Needs attention</div>
          <div className="it-attn">
            {attention.length
              ? attention.map(([n, text, to, cls]) => <Link key={to} to={to} className={cls}><b>{n}</b> {text}</Link>)
              : <span className="pill ok" style={{ padding: '8px 14px', fontSize: 14 }}>All clear: nothing needs attention</span>}
          </div>
        </>
      )}

      <div className="section-title">Menu</div>
      <div className="it-cards">
        {IT_GROUPS.map((g) => (
          <article key={g.key} className={`it-card tone-${g.tone}-v`}>
            <div className="it-card-head">
              <span className="it-badge" style={{ width: 44, height: 44 }}><Icon name={g.icon} size={22} /></span>
              <div><h3>{g.title}</h3><div className="muted small">{g.blurb}</div></div>
            </div>
            {g.items.filter(([to]) => allowed(to)).map(([to, label]) => <Link key={to} to={to}>{label}<Icon name="arrow" size={16} /></Link>)}
          </article>
        ))}
      </div>
    </>
  )
}

export default function ItHome() {
  return <ItShell>{(divisionId) => <Dashboard divisionId={divisionId} />}</ItShell>
}
