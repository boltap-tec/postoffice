import { useEffect, useState, useCallback } from 'react'
import { supabase, adminApi, SUPERADMIN_MOBILE } from '../supabase'
import { useDivisions } from '../hooks'
import { slugify, errMsg } from '../utils'
import Toast from '../components/Toast'
import { DivisionLinkCard } from './Home'
import MissentLinkCard from '../components/MissentLinkCard'

export default function Divisions() {
  const { divisions, reload } = useDivisions()
  const [admins, setAdmins] = useState([])
  const [name, setName] = useState('')
  const [slug, setSlug] = useState('')
  const [openId, setOpenId] = useState('')
  const [toast, setToast] = useState(null)
  const ok = (text) => setToast({ text })
  const fail = (e) => setToast({ type: 'err', text: errMsg(e) })

  const loadAdmins = useCallback(async () => {
    const { data } = await supabase.from('profiles').select('id, mobile, full_name, role, division_id').order('full_name')
    setAdmins(data || [])
  }, [])
  useEffect(() => { loadAdmins() }, [loadAdmins])

  const addDivision = async (e) => {
    e.preventDefault()
    const s = slugify(slug || name)
    if (!name.trim() || !s) return fail('Enter a division name')
    const { error } = await supabase.from('divisions').insert({ name: name.trim(), slug: s })
    if (error) return fail(/duplicate/.test(error.message) ? 'That division name or link already exists' : error)
    setName(''); setSlug(''); reload(); ok('Division created')
  }

  const removeDivision = async (d) => {
    if (!window.confirm(`Delete division "${d.name}"?\n\nThis also deletes ALL its offices and Aadhaar entries. This cannot be undone.`)) return
    const { error } = await supabase.from('divisions').delete().eq('id', d.id)
    if (error) return fail(error)
    reload(); ok('Division deleted')
  }

  const unassigned = admins.filter((a) => a.role === 'admin' && !a.division_id)

  return (
    <>
      <h2>Divisions &amp; Admins</h2>
      <form className="card row wrap gap" onSubmit={addDivision} style={{ alignItems: 'flex-end' }}>
        <div className="field grow" style={{ margin: 0 }}>
          <label>New division name</label>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Namakkal Division" />
        </div>
        <div className="field" style={{ margin: 0 }}>
          <label>Link name</label>
          <input value={slug} onChange={(e) => setSlug(e.target.value)} placeholder={slugify(name) || 'namakkal'} style={{ width: 170 }} />
        </div>
        <button className="btn primary">Add division</button>
      </form>

      {divisions.length === 0 && <p className="muted">No divisions yet. Add your first division above.</p>}

      {divisions.map((d) => {
        const divAdmins = admins.filter((a) => a.division_id === d.id && a.role === 'admin')
        const open = openId === d.id
        return (
          <div className="card" key={d.id}>
            <div className="row between wrap gap">
              <div>
                <h3 style={{ margin: 0 }}>{d.name}</h3>
                <div className="muted small">/d/{d.slug} · {divAdmins.length} admin(s)</div>
              </div>
              <div className="row gap">
                <button className="btn sm" onClick={() => setOpenId(open ? '' : d.id)}>{open ? 'Close' : 'Manage'}</button>
                <button className="btn sm danger" onClick={() => removeDivision(d)}>Delete</button>
              </div>
            </div>
            {open && (
              <div style={{ marginTop: 12 }}>
                <AdminList admins={divAdmins} onChange={loadAdmins} ok={ok} fail={fail} />
                <AddAdmin division={d} onDone={loadAdmins} ok={ok} fail={fail} />
                <DivisionLinkCard division={d} onToast={setToast} />
                <MissentLinkCard division={d} onToast={setToast} />
              </div>
            )}
          </div>
        )
      })}

      {unassigned.length > 0 && (
        <div className="card">
          <h3>Users without a division</h3>
          <AdminList admins={unassigned} onChange={loadAdmins} ok={ok} fail={fail} divisions={divisions} />
        </div>
      )}
      <Toast msg={toast} onClose={() => setToast(null)} />
    </>
  )
}

function AdminList({ admins, onChange, ok, fail, divisions }) {
  if (!admins.length) return <p className="muted small">No admin yet for this division.</p>
  const reset = async (a) => {
    const pw = window.prompt(`New password for ${a.full_name || a.mobile} (min 6 characters):`)
    if (!pw) return
    try { await adminApi({ action: 'reset_password', id: a.id, password: pw }); ok('Password changed') } catch (e) { fail(e) }
  }
  const del = async (a) => {
    if (!window.confirm(`Remove admin ${a.full_name || ''} (${a.mobile})? They will no longer be able to log in.`)) return
    try { await adminApi({ action: 'delete', id: a.id }); onChange(); ok('Admin removed') } catch (e) { fail(e) }
  }
  const assign = async (a, divisionId) => {
    const { error } = await supabase.from('profiles').update({ division_id: divisionId || null }).eq('id', a.id)
    if (error) return fail(error)
    onChange(); ok('Division assigned')
  }
  return (
    <div className="table-wrap">
      <table>
        <thead><tr><th>Name</th><th>Mobile</th>{divisions && <th>Division</th>}<th></th></tr></thead>
        <tbody>
          {admins.map((a) => (
            <tr key={a.id}>
              <td>{a.full_name || '—'}</td>
              <td>{a.mobile}</td>
              {divisions && (
                <td>
                  <select value={a.division_id || ''} onChange={(e) => assign(a, e.target.value)}>
                    <option value="">—</option>
                    {divisions.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                  </select>
                </td>
              )}
              <td className="right nowrap">
                {a.mobile !== SUPERADMIN_MOBILE && (
                  <>
                    <button className="btn sm c-orange" onClick={() => reset(a)}>Reset password</button>{' '}
                    <button className="btn sm danger" onClick={() => del(a)}>Remove</button>
                  </>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function AddAdmin({ division, onDone, ok, fail }) {
  const [f, setF] = useState({ full_name: '', mobile: '', password: '' })
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => setF({ ...f, [k]: k === 'mobile' ? e.target.value.replace(/\D/g, '') : e.target.value })
  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    try {
      await adminApi({ action: 'create', ...f, division_id: division.id })
      ok(`Admin created. They log in with mobile ${f.mobile} and the password you set.`)
      setF({ full_name: '', mobile: '', password: '' })
      onDone()
    } catch (e2) { fail(e2) } finally { setBusy(false) }
  }
  return (
    <form className="subcard row wrap gap" onSubmit={submit} style={{ alignItems: 'flex-end' }}>
      <div className="field grow" style={{ margin: 0 }}><label>Admin name</label><input value={f.full_name} onChange={set('full_name')} required /></div>
      <div className="field" style={{ margin: 0 }}><label>Mobile (login)</label><input inputMode="numeric" maxLength={10} value={f.mobile} onChange={set('mobile')} required style={{ width: 140 }} /></div>
      <div className="field" style={{ margin: 0 }}><label>Password</label><input value={f.password} onChange={set('password')} required minLength={6} style={{ width: 140 }} /></div>
      <button className="btn primary" disabled={busy}>{busy ? 'Creating…' : 'Create admin'}</button>
    </form>
  )
}
