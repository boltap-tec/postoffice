import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase, mobileToEmail } from '../supabase'
import { errMsg } from '../utils'
import { openIdb } from '../spm/idb'
import { SpmStore, serverApi, isOffline } from '../spm/store'
import { subOffices, officeWithBos } from '../spm/offices'
import Workspace, { saveCodesOnline, useStore } from '../spm/Workspace'
import Toast from '../components/Toast'
import Credit from '../components/Credit'
import Icon from '../components/Icon'

/* global __TOOL_VERSION__ */
const VERSION = __TOOL_VERSION__
const disk = openIdb('spm-tool')
const EVERY = 5 * 60 * 1000

const fullTime = (ts) => new Date(ts).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true })

// Who is logged in and which offices they may open.
async function whoAmI() {
  const { data: { user }, error } = await supabase.auth.getUser()
  if (error || !user) throw error || new Error('Please log in again')
  const [p, a, u] = await Promise.all([
    supabase.from('profiles').select('full_name, mobile, role, division_id').eq('id', user.id).single(),
    supabase.from('module_access').select('level').eq('user_id', user.id).eq('module_key', 'spm').maybeSingle(),
    supabase.from('spm_users').select('office_ref').eq('user_id', user.id).maybeSingle(),
  ])
  for (const r of [p, a, u]) if (r.error) throw new Error(r.error.message)
  const admin = p.data.role === 'superadmin' || p.data.role === 'admin' || a.data?.level === 'admin'
  return { name: p.data.full_name || p.data.mobile, admin, canEdit: admin || a.data?.level === 'edit', divisionId: p.data.division_id, level: a.data?.level, officeId: u.data?.office_ref || null }
}

export default function Tool() {
  const [state, setState] = useState(null) // null opening | { setup: true } | { store, office, me }
  const [toast, setToast] = useState(null)

  const start = useCallback(async () => {
    const { meta } = await disk.load()
    if (!meta.office) return setState({ setup: true })
    const store = new SpmStore({ api: serverApi(supabase, { id: meta.device, version: VERSION }), officeId: meta.office.id, disk })
    await store.open()
    setState({ store, office: meta.office, me: meta.me })
  }, [])
  useEffect(() => {
    navigator.storage?.persist?.()
    start().catch((e) => setState({ error: errMsg(e) }))
  }, [start])

  return (
    <>
      {!state && <div className="center loading"><span className="spinner" />Opening…</div>}
      {state?.error && <div className="center"><div className="card warn">The saved data on this computer could not be opened: {state.error}</div></div>}
      {state?.setup && <Setup onDone={start} />}
      {state?.store && <Main {...state} setState={setState} onToast={setToast} />}
      <Credit />
      <Toast msg={toast} onClose={() => setToast(null)} />
    </>
  )
}

function LoginForm({ onDone, note }) {
  const [mobile, setMobile] = useState('')
  const [password, setPassword] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async (e) => {
    e.preventDefault()
    setErr('')
    if (!/^\d{10}$/.test(mobile)) return setErr('Enter your 10 digit mobile number')
    setBusy(true)
    try {
      const { error } = await supabase.auth.signInWithPassword({ email: mobileToEmail(mobile), password })
      if (error) throw new Error(/invalid/i.test(error.message) ? 'Wrong mobile number or password' : isOffline(error) ? 'No internet. Connect once to log in.' : error.message)
      await onDone()
    } catch (e2) { setErr(errMsg(e2)) } finally { setBusy(false) }
  }
  return (
    <form className="card login" onSubmit={submit}>
      <img src="/icon.svg" alt="" width="64" height="64" />
      <h1>SPM Tool</h1>
      <p className="muted" style={{ marginTop: 0 }}>{note}</p>
      <div className="field"><label htmlFor="mob">Mobile number</label>
        <input id="mob" inputMode="numeric" maxLength={10} autoFocus value={mobile} onChange={(e) => setMobile(e.target.value.replace(/\D/g, ''))} /></div>
      <div className="field"><label htmlFor="pw">Password</label><input id="pw" type="password" value={password} onChange={(e) => setPassword(e.target.value)} /></div>
      {err && <div className="error">{err}</div>}
      <button className="btn primary block" disabled={busy}>{busy ? 'Please wait…' : 'Log in'}</button>
      <p className="muted small login-note">Version {VERSION}</p>
    </form>
  )
}

// First use: log in once with internet, then the tool belongs to that office.
function Setup({ onDone }) {
  const [choose, setChoose] = useState(null) // { me, offices } for an admin
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const use = async (me, officeId) => {
    const office = await officeWithBos(supabase, officeId)
    await disk.save([], [], { office, me, device: crypto.randomUUID(), cursor: 0, lastSync: null })
    await onDone()
  }
  const loggedIn = async () => {
    try {
      const me = await whoAmI()
      if (me.admin) return setChoose({ me, offices: await subOffices(supabase, me.divisionId) })
      if (!me.level) throw new Error('This login has no access to the SPM module. Ask the division admin.')
      if (!me.officeId) throw new Error('This login is not linked to an office yet. Ask the division admin to choose the office in Users & Access.')
      await use(me, me.officeId)
    } catch (e) { await supabase.auth.signOut({ scope: 'local' }); throw e }
  }
  return (
    <div className="login-wrap">
      {!choose ? <LoginForm onDone={loggedIn} note="Log in once with internet. After that it also works offline." /> : (
        <div className="card login">
          <h1>Choose the office</h1>
          <p className="muted">This computer will keep the records of this office only.</p>
          <select defaultValue="" disabled={busy} aria-label="Office" onChange={async (e) => { setBusy(true); try { await use(choose.me, e.target.value) } catch (x) { setErr(errMsg(x)); setBusy(false) } }}>
            <option value="" disabled>Select office…</option>
            {choose.offices.map((o) => <option key={o.id} value={o.id}>{o.office_name}</option>)}
          </select>
          {!choose.offices.length && <p className="muted small">No offices found for this login.</p>}
          {err && <div className="error">{err}</div>}
        </div>
      )}
    </div>
  )
}

function Main({ store, office, me, setState, onToast }) {
  const version = useStore(store)
  const [online, setOnline] = useState(navigator.onLine)
  const [error, setError] = useState('')
  const [login, setLogin] = useState(false)
  const pending = store.pending, busy = !!store.syncing
  const failed = useRef(0)

  const sync = useCallback(async (asked) => {
    if (store.syncing) return store.syncing
    setError('')
    try {
      if (!navigator.onLine) throw new Error('Failed to fetch')
      const { data, error: sErr } = await supabase.auth.getSession()
      if (!data.session) {
        if (sErr && isOffline(sErr)) throw sErr
        setLogin(true)
        return
      }
      await store.sync()
      // The B.O list, codes and rights may have changed too.
      const [o, m] = await Promise.all([officeWithBos(supabase, office.id), whoAmI()])
      await disk.save([], [], { office: o, me: m })
      setState((s) => ({ ...s, office: o, me: m }))
      setOnline(true)
      failed.current = 0
      if (asked) onToast({ text: 'Synced' })
    } catch (e) {
      failed.current = Date.now()
      if (isOffline(e)) { setOnline(false); if (asked) onToast({ type: 'err', text: 'No internet. Your entries are safe on this computer and will be sent later.' }) }
      else setError(errMsg(e))
    }
  }, [store, office.id, setState, onToast])

  useEffect(() => {
    const on = () => { setOnline(true); sync() }, off = () => setOnline(false)
    window.addEventListener('online', on); window.addEventListener('offline', off)
    const t = setInterval(() => sync(), EVERY)
    sync()
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); clearInterval(t) }
  }, [sync])
  // A little after the last entry; not again and again while the server cannot be reached.
  useEffect(() => {
    if (!pending || busy || Date.now() - failed.current < 60000) return
    const t = setTimeout(() => sync(), 4000)
    return () => clearTimeout(t)
  }, [version, pending, busy, sync])

  const saveCodes = async (list) => {
    try { await saveCodesOnline(supabase, office.id, list) } finally {
      const o = await officeWithBos(supabase, office.id)
      await disk.save([], [], { office: o })
      setState((s) => ({ ...s, office: o }))
    }
  }
  const logout = async () => {
    if (pending && !window.confirm(`${pending} entries are not sent yet and will be LOST. Press Cancel and sync first.\n\nLog out anyway?`)) return
    if (!window.confirm(`Log out and remove the records of ${office.office_name} from this computer? What is already synced stays online.`)) return
    await disk.clear()
    await supabase.auth.signOut({ scope: 'local' })
    setState({ setup: true })
  }

  return (
    <>
      <header className="topbar no-print" style={{ flexWrap: 'wrap' }}>
        <div><b style={{ fontSize: 18 }}>SPM Tool · {office.office_name}</b><div className="small" style={{ opacity: 0.9 }}>{me.name} · {office.bos.length} B.Os · Version {VERSION}</div></div>
        <div className="row wrap gap" style={{ alignItems: 'center' }}>
          <div className="small" style={{ textAlign: 'right' }} aria-live="polite">
            <div><b>Last sync: {store.lastSync ? fullTime(store.lastSync) : 'not yet'}</b></div>
            <div>{online ? 'Online' : 'Offline'} · {busy ? 'Syncing…' : pending ? `${pending} entries waiting to be sent` : 'Nothing waiting'}</div>
          </div>
          <button className="btn" disabled={busy} onClick={() => sync(true)}><Icon name="swap" size={16} />{busy ? 'Syncing…' : 'Sync now'}</button>
          <button className="btn ghost" onClick={logout}>Log out</button>
        </div>
      </header>
      <main className="main">
        {error && <div className="card warn">Sync did not finish: {error} Your entries are still on this computer.</div>}
        {!me.canEdit && <div className="card warn">Your login can only view this office.</div>}
        {login ? <div style={{ maxWidth: 400, margin: '0 auto' }}>
          <LoginForm note="Your login has expired. Log in again to sync; your entries are safe." onDone={async () => { setLogin(false); sync(true) }} />
          <button className="btn block" onClick={() => setLogin(false)}>Continue without syncing</button>
        </div>
          : <Workspace store={store} office={office} canEdit={me.canEdit} saveCodes={online ? saveCodes : null} onToast={onToast} />}
      </main>
    </>
  )
}
