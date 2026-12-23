import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../../supabase'
import { useAuth } from '../../auth'
import { useActiveDivision } from '../../hooks'
import { errMsg, fmtDate, fmtTime } from '../../utils'
import { SpmStore, serverApi } from '../../spm/store'
import { subOffices, officeWithBos } from '../../spm/offices'
import Workspace, { saveCodesOnline } from '../../spm/Workspace'
import DivisionPicker from '../../components/DivisionPicker'
import Toast from '../../components/Toast'
import Icon from '../../components/Icon'

export const TOOL_URL = 'https://github.com/boltap-tec/postoffice/releases/download/spm-tool/SPM-Tool-Setup.exe'

// SPM module: an SPM works in their own office; admins see every office of the division.
export default function Spm() {
  const { profile, levelOf } = useAuth()
  const ctx = useActiveDivision()
  const admin = levelOf('spm') >= 3
  const [mine, setMine] = useState(undefined)
  const [picked, setPicked] = useState('')
  const [toast, setToast] = useState(null)

  useEffect(() => {
    if (admin) return
    supabase.from('spm_users').select('office_ref').eq('user_id', profile.id).maybeSingle()
      .then(({ data, error }) => { if (error) setToast({ type: 'err', text: errMsg(error) }); setMine(data?.office_ref || null) })
  }, [admin, profile.id])
  useEffect(() => { setPicked('') }, [ctx.divisionId])

  const officeId = admin ? picked : mine
  return (
    <>
      <div className="crumbs"><Link to="/">Home</Link><span>›</span>{admin && picked ? <><Link to="/spm" onClick={() => setPicked('')}>SPM</Link><span>›</span><b>Office</b></> : <b>SPM</b>}</div>
      <h2>Half Margin &amp; Interest Posting</h2>
      {admin && !picked && <DivisionPicker ctx={ctx} />}
      {admin && !picked && (ctx.divisionId ? <Overview divisionId={ctx.divisionId} onOpen={setPicked} onToast={setToast} /> : <p className="muted">{ctx.canPick ? 'Select a division.' : 'Your account has no division yet.'}</p>)}
      {!admin && mine === undefined && <p className="muted">Loading…</p>}
      {!admin && mine === null && <div className="card warn">Your login is not linked to an office yet. Ask the division admin to choose your office in Users &amp; Access.</div>}
      {officeId && <Office key={officeId} officeId={officeId} canEdit={levelOf('spm') >= 2} onToast={setToast} />}
      {!(admin && picked) && <ToolCard />}
      <Toast msg={toast} onClose={() => setToast(null)} />
    </>
  )
}

function Office({ officeId, canEdit, onToast }) {
  const [state, setState] = useState(null)
  const [error, setError] = useState('')
  const load = useCallback(async () => {
    setError('')
    try {
      const store = new SpmStore({ api: serverApi(supabase), officeId })
      const [office] = await Promise.all([officeWithBos(supabase, officeId), store.sync()])
      setState({ store, office })
    } catch (e) { setError(errMsg(e)) }
  }, [officeId])
  useEffect(() => { load() }, [load])

  if (error) return <div className="card warn">{error} <button className="btn sm" onClick={load}>Try again</button></div>
  if (!state) return <div className="loading"><span className="spinner" />Loading the office's records…</div>
  const { store, office } = state
  const saveCodes = async (list) => {
    try { await saveCodesOnline(supabase, officeId, list) } finally { const o = await officeWithBos(supabase, officeId); setState((s) => ({ ...s, office: o })) }
  }
  return (
    <>
      <div className="row wrap gap" style={{ alignItems: 'center', marginBottom: 12 }}>
        <b style={{ fontSize: 18 }}>{office.office_name}</b><span className="muted">{office.bos.length} B.Os</span>
        {!canEdit && <span className="pill ok">View only</span>}
        <button className="btn sm" onClick={() => store.sync().then(() => onToast({ text: 'Up to date' }), (e) => onToast({ type: 'err', text: errMsg(e) }))}>Refresh</button>
      </div>
      {!office.bos.length && <div className="card warn">Office Details has no B.O with “{office.office_name}” as its Sub Office. Ask the division admin to correct the Sub Office Name of your B.Os.</div>}
      <Workspace store={store} office={office} canEdit={canEdit} saveCodes={saveCodes} onToast={onToast} />
    </>
  )
}

function Overview({ divisionId, onOpen, onToast }) {
  const [rows, setRows] = useState(null)
  const [q, setQ] = useState('')
  useEffect(() => {
    let live = true
    setRows(null)
    Promise.all([subOffices(supabase, divisionId), supabase.rpc('spm_overview', { p_division: divisionId }),
      supabase.from('spm_users').select('office_ref, profiles!inner(full_name, mobile, division_id)').eq('profiles.division_id', divisionId)])
      .then(([offices, { data, error }, { data: users }]) => {
        if (error) throw error
        const by = Object.fromEntries((data || []).map((r) => [r.office_ref, r]))
        if (live) setRows(offices.map((o) => ({ ...o, ...by[o.id], users: (users || []).filter((u) => u.office_ref === o.id).map((u) => u.profiles.full_name || u.profiles.mobile) })))
      }).catch((e) => { if (live) { setRows([]); onToast({ type: 'err', text: errMsg(e) }) } })
    return () => { live = false }
  }, [divisionId])
  if (!rows) return <p className="muted">Loading…</p>
  const shown = rows.filter((r) => `${r.office_name} ${r.sub_division}`.toLowerCase().includes(q.toLowerCase()))
  return (
    <div className="card">
      <div className="row wrap gap" style={{ alignItems: 'center' }}>
        <input className="grow" placeholder="Search office or sub division" value={q} onChange={(e) => setQ(e.target.value)} />
        <span className="muted small">{rows.filter((r) => r.last_change).length} of {rows.length} offices have records · {rows.filter((r) => !r.users.length).length} have no login</span>
      </div>
      <div className="table-wrap tall" style={{ marginTop: 10 }}>
        <table>
          <thead><tr><th>Office</th><th>Login</th><th className="num">Half Margin</th><th>Latest</th><th className="num">Accounts</th><th className="num">Passbooks this year</th><th>Last change</th><th>Tool last sync</th><th></th></tr></thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.id}>
                <td><b>{r.office_name}</b><div className="muted small">{r.sub_division}</div></td>
                <td>{r.users.join(', ') || <span className="muted small">No login</span>}</td>
                <td className="num">{r.half_margin || 0}</td><td>{fmtDate(r.last_half_margin)}</td><td className="num">{r.accounts || 0}</td><td className="num">{r.passbooks || 0}</td>
                <td>{fmtTime(r.last_change) || <span className="pill bad">Nothing yet</span>}</td><td>{fmtTime(r.tool_sync) || '—'}</td>
                <td className="right"><button className="btn sm" onClick={() => onOpen(r.id)}>Open</button></td>
              </tr>
            ))}
            {!shown.length && <tr><td colSpan={9} className="muted center-text">No offices</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function ToolCard() {
  return (
    <div className="card">
      <h3><Icon name="cpu" size={18} />SPM Tool for the office computer</h3>
      <p className="muted small">Works without internet and syncs with this page when the internet is back. Install it on the office computer (Windows 10 or 11) and log in once with the same mobile number and password.</p>
      <a className="btn primary" href={TOOL_URL}>Download SPM Tool</a>
      <p className="muted small">Windows may say it does not recognise the app: press <b>More info</b>, then <b>Run anyway</b>. The tool keeps customer details on the computer, so install it only on an official computer.</p>
    </div>
  )
}
