import { useEffect, useState, useCallback } from 'react'
import { Link } from 'react-router-dom'
import { supabase, adminApi } from '../supabase'
import { useAuth, LEVEL_LABEL } from '../auth'
import { useActiveDivision } from '../hooks'
import { errMsg } from '../utils'
import { subOffices } from '../spm/offices'
import DivisionPicker from '../components/DivisionPicker'
import Toast from '../components/Toast'
import Icon from '../components/Icon'

// Users & module access: who can View / Edit / Admin each module of a division.
export default function Users() {
  const ctx = useActiveDivision()
  const [toast, setToast] = useState(null)
  return (
    <>
      <div className="crumbs"><Link to="/">Home</Link><span>›</span><b>Users &amp; Access</b></div>
      <h2>Users &amp; module access</h2>
      <p className="muted small" style={{ marginTop: -6 }}>
        <b>View</b> = can only see the module. <b>Edit</b> = can also add, change and delete. <b>Admin</b> = can also add users and give them View / Edit on that module.
        For <b>SPM</b>, also choose the office: the login then opens only that S.O and its B.Os.
        Division admins always have full access to every module.
      </p>
      <DivisionPicker ctx={ctx} />
      {ctx.divisionId
        ? <DivisionUsers divisionId={ctx.divisionId} onToast={setToast} />
        : <p className="muted">{ctx.canPick ? 'Select a division.' : 'Your account has no division yet.'}</p>}
      <Toast msg={toast} onClose={() => setToast(null)} />
    </>
  )
}

function DivisionUsers({ divisionId, onToast }) {
  const { profile, isSuper, isDivAdmin, levelOf } = useAuth()
  const [modules, setModules] = useState([])
  const [users, setUsers] = useState(null)
  const [rights, setRights] = useState({})
  const [offices, setOffices] = useState([]) // S.O / H.O list, for the SPM module
  const [officeOf, setOfficeOf] = useState({})
  const ok = (text) => onToast({ text })
  const fail = (e) => onToast({ type: 'err', text: errMsg(e) })

  // Levels the logged-in person may give on module m.
  const giveable = (m) => (isSuper || isDivAdmin ? ['view', 'edit', 'admin'] : levelOf(m) >= 3 ? ['view', 'edit'] : [])

  const load = useCallback(async () => {
    const [{ data: mods }, { data: people, error }] = await Promise.all([
      supabase.from('modules').select('key, name, enabled').order('sort'),
      supabase.from('profiles').select('id, mobile, full_name, role').eq('division_id', divisionId).order('full_name'),
    ])
    if (error) return fail(error)
    setModules((mods || []).filter((m) => m.enabled))
    const ids = (people || []).map((p) => p.id)
    const { data: acc } = ids.length ? await supabase.from('module_access').select('user_id, module_key, level').in('user_id', ids) : { data: [] }
    const r = {}
    for (const a of acc || []) (r[a.user_id] ||= {})[a.module_key] = a.level
    setRights(r)
    if ((mods || []).some((m) => m.enabled && m.key === 'spm')) {
      const [list, { data: links }] = await Promise.all([subOffices(supabase, divisionId).catch((e) => { fail(e); return [] }), ids.length ? supabase.from('spm_users').select('user_id, office_ref').in('user_id', ids) : { data: [] }])
      setOffices(list)
      setOfficeOf(Object.fromEntries((links || []).map((l) => [l.user_id, l.office_ref])))
    }
    setUsers(people || [])
  }, [divisionId])
  useEffect(() => { load() }, [load])

  const setLevel = async (u, m, level) => {
    const { error } = level
      ? await supabase.from('module_access').upsert({ user_id: u.id, module_key: m, level, granted_by: profile.id })
      : await supabase.from('module_access').delete().eq('user_id', u.id).eq('module_key', m)
    if (error) return fail(/row-level|policy/i.test(error.message) ? 'You are not allowed to change this right' : error)
    setRights((r) => ({ ...r, [u.id]: { ...r[u.id], [m]: level || undefined } }))
    ok(level ? `${u.full_name || u.mobile}: ${LEVEL_LABEL[level]} on ${modules.find((x) => x.key === m)?.name}` : 'Access removed')
  }

  const setOffice = async (u, office_ref) => {
    const { error } = await linkOffice(u.id, office_ref)
    if (error) return fail(error)
    setOfficeOf((o) => ({ ...o, [u.id]: office_ref }))
    ok(`${u.full_name || u.mobile}: ${offices.find((o) => o.id === office_ref)?.office_name || 'no office'}`)
  }

  const reset = async (u) => {
    const pw = window.prompt(`New password for ${u.full_name || u.mobile} (min 6 characters):`)
    if (!pw) return
    try { await adminApi({ action: 'reset_password', id: u.id, password: pw }); ok('Password changed') } catch (e) { fail(e) }
  }
  const remove = async (u) => {
    if (!window.confirm(`Remove ${u.full_name || ''} (${u.mobile})? They will no longer be able to log in.`)) return
    try { await adminApi({ action: 'delete', id: u.id }); load(); ok('User removed') } catch (e) { fail(e) }
  }

  if (!users) return <p className="muted">Loading…</p>
  const admins = users.filter((u) => u.role === 'admin')
  const staff = users.filter((u) => u.role === 'user')

  return (
    <>
      <AddUser offices={offices} modules={modules} giveable={giveable} onDone={load} ok={ok} fail={fail} divisionId={divisionId} />
      <div className="card">
        <h3><Icon name="users" size={18} />Users ({staff.length})</h3>
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Name</th><th>Mobile</th>{modules.map((m) => <th key={m.key}>{m.name}</th>)}<th></th></tr>
            </thead>
            <tbody>
              {staff.map((u) => {
                const self = u.id === profile.id
                return (
                  <tr key={u.id}>
                    <td>{u.full_name || '—'}{self && <span className="muted small"> (you)</span>}</td>
                    <td>{u.mobile}</td>
                    {modules.map((m) => {
                      const cur = rights[u.id]?.[m.key] || ''
                      const can = giveable(m.key)
                      const locked = self || !can.length || (cur === 'admin' && !can.includes('admin'))
                      return (
                        <td key={m.key}>
                          {locked
                            ? <LevelPill level={cur} />
                            : (
                              <select value={cur} onChange={(e) => setLevel(u, m.key, e.target.value)} aria-label={`${m.name} access for ${u.full_name || u.mobile}`}>
                                <option value="">No access</option>
                                {can.map((l) => <option key={l} value={l}>{LEVEL_LABEL[l]}</option>)}
                              </select>
                            )}
                          {m.key === 'spm' && (cur === 'view' || cur === 'edit') && (
                            <div style={{ marginTop: 6 }}>
                              {locked ? <span className="small">{offices.find((o) => o.id === officeOf[u.id])?.office_name}</span>
                                : <OfficeSelect offices={offices} value={officeOf[u.id] || ''} onChange={(id) => setOffice(u, id)} label={`SPM office of ${u.full_name || u.mobile}`} />}
                              {!officeOf[u.id] && <div className="small" style={{ color: 'var(--bad)' }}>Choose the office</div>}
                            </div>
                          )}
                        </td>
                      )
                    })}
                    <td className="right nowrap">
                      {!self && (
                        <>
                          <button className="btn sm c-orange" onClick={() => reset(u)}>Reset password</button>{' '}
                          <button className="btn sm danger" onClick={() => remove(u)}>Remove</button>
                        </>
                      )}
                    </td>
                  </tr>
                )
              })}
              {!staff.length && <tr><td colSpan={modules.length + 3} className="muted center-text">No users yet. Add one above.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
      {admins.length > 0 && (
        <div className="card">
          <h3>Division admins</h3>
          <p className="muted small">Full access to every module of this division.{isSuper ? <> Manage them in <Link to="/divisions">Divisions &amp; Admins</Link>.</> : ''}</p>
          <ul style={{ margin: 0 }}>
            {admins.map((a) => <li key={a.id}>{a.full_name || '—'} · {a.mobile}</li>)}
          </ul>
        </div>
      )}
    </>
  )
}

function LevelPill({ level }) {
  if (!level) return <span className="muted small">No access</span>
  return <span className={`pill ${level === 'admin' ? 'bad' : level === 'edit' ? 'warn' : 'ok'}`}>{LEVEL_LABEL[level]}</span>
}

// The office whose Half Margin and Interest Posting the login may open.
const linkOffice = (user_id, office_ref) => (office_ref
  ? supabase.from('spm_users').upsert({ user_id, office_ref })
  : supabase.from('spm_users').delete().eq('user_id', user_id))

function OfficeSelect({ offices, value, onChange, label }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} aria-label={label}>
      <option value="">Select office…</option>
      {offices.map((o) => <option key={o.id} value={o.id}>{o.office_name}</option>)}
    </select>
  )
}

function AddUser({ offices, modules, giveable, onDone, ok, fail, divisionId }) {
  const blank = { full_name: '', mobile: '', password: '', access: {}, office: '' }
  const [f, setF] = useState(blank)
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => setF({ ...f, [k]: k === 'mobile' ? e.target.value.replace(/\D/g, '') : e.target.value })
  const needsOffice = ['view', 'edit'].includes(f.access.spm)
  const mine = modules.filter((m) => giveable(m.key).length)
  const spm = mine.some((m) => m.key === 'spm')
  // Choosing an office makes the user an SPM: Edit, unless View was already chosen.
  const pickOffice = (office) => setF({ ...f, office, access: { ...f.access, spm: office ? f.access.spm || 'edit' : f.access.spm } })
  const submit = async (e) => {
    e.preventDefault()
    if (!Object.values(f.access).some(Boolean)) return fail('Give access to at least one module')
    if (needsOffice && !f.office) return fail('Choose the SPM office of this user')
    setBusy(true)
    try {
      const { office, ...user } = f
      const { id } = await adminApi({ action: 'create', role: 'user', division_id: divisionId, ...user })
      if (needsOffice) {
        const { error } = await linkOffice(id, office)
        if (error) { onDone(); throw new Error(`User created, but the office was not saved (${error.message}). Choose it in the list below.`) }
      }
      ok(`User created. They log in with mobile ${f.mobile} and the password you set.`)
      setF(blank)
      onDone()
    } catch (e2) { fail(e2) } finally { setBusy(false) }
  }
  if (!mine.length) return null
  return (
    <form className="card" onSubmit={submit}>
      <h3><Icon name="plus" size={18} />Add user</h3>
      <div className="row wrap gap" style={{ alignItems: 'flex-end' }}>
        <div className="field grow" style={{ margin: 0 }}><label>Name</label><input value={f.full_name} onChange={set('full_name')} required /></div>
        <div className="field" style={{ margin: 0 }}><label>Mobile (login)</label><input inputMode="numeric" maxLength={10} value={f.mobile} onChange={set('mobile')} required style={{ width: 140 }} /></div>
        <div className="field" style={{ margin: 0 }}><label>Password</label><input value={f.password} onChange={set('password')} required minLength={6} style={{ width: 140 }} /></div>
      </div>
      <div className="row wrap gap" style={{ marginTop: 12, alignItems: 'flex-end' }}>
        {mine.map((m) => (
          <div className="field" key={m.key} style={{ margin: 0 }}>
            <label>{m.name}</label>
            <select value={f.access[m.key] || ''} onChange={(e) => setF({ ...f, access: { ...f.access, [m.key]: e.target.value }, ...(m.key === 'spm' && !e.target.value && { office: '' }) })}>
              <option value="">No access</option>
              {giveable(m.key).map((l) => <option key={l} value={l}>{LEVEL_LABEL[l]}</option>)}
            </select>
          </div>
        ))}
      </div>
      {spm && (
        <div className="field" style={{ margin: '14px 0 0', maxWidth: 420 }}>
          <label>SPM office (S.O / H.O){needsOffice ? ' *' : ''}</label>
          {f.access.spm === 'admin' ? <div className="static">All offices of the division</div>
            : <OfficeSelect offices={offices} value={f.office} onChange={pickOffice} label="SPM office" />}
          <div className="muted small">{offices.length ? 'For an SPM, choose the office here. They see only this office and its B.Os. Leave empty for other users.'
            : 'No S.O or H.O found in Office Details of this division.'}</div>
        </div>
      )}
      <button className="btn primary" style={{ marginTop: 14 }} disabled={busy}>{busy ? 'Creating…' : 'Create user'}</button>
    </form>
  )
}
