import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_ANON_KEY

export const configured = Boolean(url && key)
export const supabase = configured ? createClient(url, key) : null

export const SUPERADMIN_MOBILE = '9626262427'
const DOMAIN = import.meta.env.VITE_LOGIN_EMAIL_DOMAIN || 'po.local'
export const mobileToEmail = (mobile) => `${String(mobile).trim()}@${DOMAIN}`

// Calls our Vercel API with the logged-in user's token.
export async function adminApi(body) {
  const { data } = await supabase.auth.getSession()
  const res = await fetch('/api/admin-users', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token || ''}` },
    body: JSON.stringify(body),
  })
  const json = await res.json().catch(() => ({ error: `Server error (${res.status})` }))
  if (!res.ok) throw new Error(json.error || 'Request failed')
  return json
}
