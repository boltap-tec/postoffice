import { createContext, useContext, useEffect, useState, useCallback } from 'react'
import { supabase, mobileToEmail } from './supabase'

const AuthCtx = createContext(null)
export const useAuth = () => useContext(AuthCtx)

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null)
  const [profile, setProfile] = useState(null)
  const [loading, setLoading] = useState(true)

  const loadProfile = useCallback(async (s) => {
    if (!s) { setProfile(null); return }
    const { data } = await supabase.from('profiles')
      .select('id, mobile, full_name, role, division_id, divisions(id, name, slug)')
      .eq('id', s.user.id).single()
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

  const isSuper = profile?.role === 'superadmin'
  return (
    <AuthCtx.Provider value={{ session, profile, loading, isSuper, signIn, signOut, reloadProfile: () => loadProfile(session) }}>
      {children}
    </AuthCtx.Provider>
  )
}
