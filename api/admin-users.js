// Vercel serverless function: user management.
//  - superadmin: creates division admins and users in any division.
//  - division admin: creates users in their division with View / Edit / Admin on any module.
//  - module admin (a user with 'admin' on a module): creates users in their division with View / Edit on that module.
// Needs env vars on Vercel: SUPABASE_URL (or VITE_SUPABASE_URL), SUPABASE_SERVICE_ROLE_KEY
import { createClient } from '@supabase/supabase-js'

const DOMAIN = process.env.VITE_LOGIN_EMAIL_DOMAIN || 'po.local'
const LEVELS = ['view', 'edit', 'admin']

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })

  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !serviceKey) return res.status(500).json({ error: 'Server is missing SUPABASE_SERVICE_ROLE_KEY' })

  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })

  // Who is calling, and what may they manage?
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '')
  const { data: userData, error: userErr } = await admin.auth.getUser(token)
  if (userErr || !userData?.user) return res.status(401).json({ error: 'Please log in again' })
  const myId = userData.user.id
  const { data: me } = await admin.from('profiles').select('role, division_id').eq('id', myId).single()
  const isSuper = me?.role === 'superadmin'
  const isDivAdmin = me?.role === 'admin' && !!me.division_id
  const { data: myAccess } = await admin.from('module_access').select('module_key, level').eq('user_id', myId)
  const myAdminModules = me?.division_id ? (myAccess || []).filter((a) => a.level === 'admin').map((a) => a.module_key) : []
  if (!isSuper && !isDivAdmin && !myAdminModules.length) return res.status(403).json({ error: 'You are not allowed to manage users' })

  // May the caller give this level on this module?
  const canGive = (moduleKey, level) => {
    if (!LEVELS.includes(level)) return false
    if (isSuper || isDivAdmin) return true
    return level !== 'admin' && myAdminModules.includes(moduleKey)
  }

  // May the caller reset / remove this user? Module admins only touch users whose every right is in their own modules.
  const canTouch = async (id) => {
    if (id === myId) return 'You cannot change your own account here'
    const { data: t } = await admin.from('profiles').select('role, division_id').eq('id', id).single()
    if (!t) return 'User not found'
    if (t.role === 'superadmin') return 'Cannot change the superadmin'
    if (isSuper) return null
    if (t.role !== 'user' || t.division_id !== me.division_id) return 'You can only manage users of your own division'
    if (isDivAdmin) return null
    const { data: rights } = await admin.from('module_access').select('module_key, level').eq('user_id', id)
    const ok = (rights || []).every((r) => r.level !== 'admin' && myAdminModules.includes(r.module_key))
    return ok ? null : 'This user has rights on other modules. Ask the division admin.'
  }

  let body = req.body || {}
  if (typeof body === 'string') { try { body = JSON.parse(body) } catch { body = {} } }

  try {
    switch (body.action) {
      case 'create': {
        const mobile = String(body.mobile || '').trim()
        const password = String(body.password || '')
        const role = isSuper && body.role !== 'user' ? 'admin' : 'user'
        const divisionId = isSuper ? body.division_id : me.division_id
        if (!/^\d{10}$/.test(mobile)) return res.status(400).json({ error: 'Mobile must be 10 digits' })
        if (password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters' })
        if (!divisionId) return res.status(400).json({ error: 'Choose a division' })

        const access = role === 'user'
          ? Object.entries(body.access || {}).filter(([, level]) => level).map(([module_key, level]) => ({ module_key, level }))
          : []
        if (role === 'user' && !access.length) return res.status(400).json({ error: 'Give the user access to at least one module' })
        const bad = access.find((a) => !canGive(a.module_key, a.level))
        if (bad) return res.status(403).json({ error: `You cannot give "${bad.level}" on ${bad.module_key}` })

        const { data, error } = await admin.auth.admin.createUser({
          email: `${mobile}@${DOMAIN}`,
          password,
          email_confirm: true,
          user_metadata: { full_name: body.full_name || '' },
        })
        if (error) {
          const msg = /already/i.test(error.message) ? 'A user with this mobile number already exists' : error.message
          return res.status(400).json({ error: msg })
        }
        const { error: pErr } = await admin.from('profiles').upsert({
          id: data.user.id, mobile, full_name: body.full_name || null, role, division_id: divisionId,
        })
        if (pErr) { await admin.auth.admin.deleteUser(data.user.id); return res.status(400).json({ error: pErr.message }) }
        if (access.length) {
          const { error: aErr } = await admin.from('module_access')
            .insert(access.map((a) => ({ ...a, user_id: data.user.id, granted_by: myId })))
          if (aErr) { await admin.auth.admin.deleteUser(data.user.id); return res.status(400).json({ error: aErr.message }) }
        }
        return res.json({ ok: true, id: data.user.id })
      }

      case 'reset_password': {
        if (String(body.password || '').length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters' })
        const no = await canTouch(body.id)
        if (no) return res.status(403).json({ error: no })
        const { error } = await admin.auth.admin.updateUserById(body.id, { password: body.password })
        if (error) return res.status(400).json({ error: error.message })
        return res.json({ ok: true })
      }

      case 'delete': {
        const no = await canTouch(body.id)
        if (no) return res.status(403).json({ error: no })
        const { error } = await admin.auth.admin.deleteUser(body.id)
        if (error) return res.status(400).json({ error: error.message })
        return res.json({ ok: true })
      }

      default:
        return res.status(400).json({ error: 'Unknown action' })
    }
  } catch (e) {
    return res.status(500).json({ error: e.message || 'Server error' })
  }
}
