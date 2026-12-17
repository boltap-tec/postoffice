// Vercel serverless function: superadmin-only user management.
// Needs env vars on Vercel: SUPABASE_URL (or VITE_SUPABASE_URL), SUPABASE_SERVICE_ROLE_KEY
import { createClient } from '@supabase/supabase-js'

const DOMAIN = process.env.VITE_LOGIN_EMAIL_DOMAIN || 'po.local'

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })

  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !serviceKey) return res.status(500).json({ error: 'Server is missing SUPABASE_SERVICE_ROLE_KEY' })

  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })

  // Who is calling?
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '')
  const { data: userData, error: userErr } = await admin.auth.getUser(token)
  if (userErr || !userData?.user) return res.status(401).json({ error: 'Please log in again' })
  const { data: me } = await admin.from('profiles').select('role').eq('id', userData.user.id).single()
  if (me?.role !== 'superadmin') return res.status(403).json({ error: 'Only the superadmin can manage users' })

  let body = req.body || {}
  if (typeof body === 'string') { try { body = JSON.parse(body) } catch { body = {} } }

  try {
    switch (body.action) {
      case 'create': {
        const mobile = String(body.mobile || '').trim()
        const password = String(body.password || '')
        if (!/^\d{10}$/.test(mobile)) return res.status(400).json({ error: 'Mobile must be 10 digits' })
        if (password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters' })
        if (!body.division_id) return res.status(400).json({ error: 'Choose a division' })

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
          id: data.user.id, mobile, full_name: body.full_name || null,
          role: 'admin', division_id: body.division_id,
        })
        if (pErr) return res.status(400).json({ error: pErr.message })
        return res.json({ ok: true, id: data.user.id })
      }

      case 'reset_password': {
        if (String(body.password || '').length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters' })
        const { error } = await admin.auth.admin.updateUserById(body.id, { password: body.password })
        if (error) return res.status(400).json({ error: error.message })
        return res.json({ ok: true })
      }

      case 'delete': {
        if (body.id === userData.user.id) return res.status(400).json({ error: 'You cannot delete yourself' })
        const { data: target } = await admin.from('profiles').select('role').eq('id', body.id).single()
        if (target?.role === 'superadmin') return res.status(400).json({ error: 'Cannot delete the superadmin' })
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
