import { createContext, useContext, useEffect, useState, useCallback } from 'react'
import { supabase, mobileToEmail } from './supabase'

const AuthCtx = createContext(null)
export const useAuth = () => useContext(AuthCtx)

export const LEVEL_RANK = { view: 1, edit: 2, admin: 3 }
export const LEVEL_LABEL = { view: 'View', edit: 'Edit', admin: 'Admin' }

// The module a screen belongs to, set by the route (see App.jsx).
export const ModuleCtx = createContext(null)
// true when the user may change data on the current screen's module.
export function useCanEdit() {
  const m = useContext(ModuleCtx)
  const { levelOf } = useAuth()
  return m ? levelOf(m) >= 2 : true
}

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null)
  const [profile, setProfile] = useState(null)
  const [access, setAccess] = useState({})
  const [spmOffice, setSpmOffice] = useState(undefined)
  const [loading, setLoading] = useState(true)

  const loadProfile = useCallback(async (s) => {
    if (!s) { setProfile(null); setAccess({}); return }
    const [{ data }, { data: rights }] = await Promise.all([
      supabase.from('profiles').select('id, mobile, full_name, role, division_id, divisions(id, name, slug)').eq('id', s.user.id).single(),
      supabase.from('module_access').select('module_key, level').eq('user_id', s.user.id),
    ])
    const levels = Object.fromEntries((rights || []).map((r) => [r.module_key, r.level]))
    // An SPM belongs to one S.O / H.O: undefined = not an SPM, null = no office chosen yet.
    let office
    if (data?.role === 'user' && ['view', 'edit'].includes(levels.spm)) {
      const { data: link } = await supabase.from('spm_users').select('office_ref').eq('user_id', s.user.id).maybeSingle()
      office = link?.office_ref || null
    }
    setSpmOffice(office)
    setAccess(levels)
    setProfile(data || null)
  }, [])

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data }) => {
      setSession(data.session)
      await loadProfile(data.session)
      setLoading(false)
    })
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => {
      setSession(s)
      setTimeout(() => loadProfile(s), 0)
    })
    return () => sub.subscription.unsubscribe()
  }, [loadProfile])

  const signIn = async (mobile, password) => {
    const { error } = await supabase.auth.signInWithPassword({ email: mobileToEmail(mobile), password })
    if (error) throw new Error(/invalid/i.test(error.message) ? 'Wrong mobile number or password' : error.message)
  }
  const signOut = () => supabase.auth.signOut()
  // The logged-in user changes their own password; the current one is checked by signing in with it.
  const changePassword = async (current, next) => {
    const { error: wrong } = await supabase.auth.signInWithPassword({ email: session.user.email, password: current })
    if (wrong) throw new Error(/invalid/i.test(wrong.message) ? 'Current password is wrong' : wrong.message)
    const { error } = await supabase.auth.updateUser({ password: next })
    if (error) throw error
    // Best effort: the password is already changed even if this fails.
    await supabase.auth.signOut({ scope: 'others' }).catch(() => {})
  }

  const isSuper = profile?.role === 'superadmin'
  // Division admin: full rights on every module of their own division.
  const isDivAdmin = profile?.role === 'admin' && !!profile?.division_id
  // 0 none, 1 view, 2 edit, 3 admin
  const levelOf = (m) => (isSuper || isDivAdmin ? 3 : profile?.division_id ? LEVEL_RANK[access[m]] || 0 : 0)
  const canView = (m) => levelOf(m) >= 1
  const canEdit = (m) => levelOf(m) >= 2
  const adminModules = Object.keys(access).filter((m) => access[m] === 'admin')
  const canManageUsers = isSuper || isDivAdmin || (!!profile?.division_id && adminModules.length > 0)
  const roleLabel = isSuper ? 'Superadmin' : isDivAdmin ? 'Division admin' : adminModules.length ? 'Module admin' : 'User'

  return (
    <AuthCtx.Provider value={{
      session, profile, loading, isSuper, isDivAdmin, access, spmOffice, levelOf, canView, canEdit, canManageUsers, roleLabel,
      signIn, signOut, changePassword, reloadProfile: () => loadProfile(session),
    }}>
      {children}
    </AuthCtx.Provider>
  )
}
