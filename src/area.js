// Shared helpers for the Area Directory (public collection page and admin screen).

export const CATS = [
  { key: 'HO', label: 'Head Post Office (HO)', plural: 'Head Post Offices', badge: 'H.O', tone: 'ho' },
  { key: 'SO', label: 'Sub Post Office (SO)', plural: 'Sub Post Offices', badge: 'S.O', tone: 'so' },
  { key: 'BO', label: 'Branch Post Office (BO)', plural: 'Branch Post Offices', badge: 'B.O', tone: 'bo' },
]
export const catOf = (k) => CATS.find((c) => c.key === k) || CATS[1]

export const KINDS = { area: 'Area / Street / Village', addressee: 'Addressee / Firm' }

// "Karur Sub Division" -> "Karur"
export const shortSub = (s) => (s || 'Other').replace(/\s*sub[\s-]*division\s*$/i, '').trim() || 'Other'
export const subInitials = (s) => shortSub(s).replace(/[^A-Za-z]/g, '').slice(0, 2).toUpperCase() || '–'

// 639136 -> "639 136"
export const fmtPin = (p) => {
  const d = String(p || '').replace(/\D/g, '')
  return d.length === 6 ? `${d.slice(0, 3)} ${d.slice(3)}` : p || ''
}
// 9952154006 -> "99521 54006"
export const fmtMobile = (m) => {
  const d = String(m || '').replace(/\D/g, '')
  return d.length === 10 ? `${d.slice(0, 5)} ${d.slice(5)}` : m || ''
}

// "A/w" (account with) office shown under an office name.
export function awOffice(o) {
  if (o.category === 'BO') return o.sub_office_name || ''
  if (o.category === 'SO') return o.head_office_name || ''
  return ''
}

// ALL CAPS or all small letters -> Title Case; mixed case is kept as typed.
export function tidyName(s) {
  const t = String(s || '').replace(/\s+/g, ' ').trim()
  if (t !== t.toUpperCase() && t !== t.toLowerCase()) return t
  return t.toLowerCase().replace(/(^|[\s.,(/-])([a-z])/g, (_, a, b) => a + b.toUpperCase())
}

// A random id for this phone, so its sender can edit or withdraw what they sent.
export function deviceToken() {
  let t = localStorage.getItem('po.areaToken')
  if (!t) {
    t = (crypto.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`)
    localStorage.setItem('po.areaToken', t)
  }
  return t
}

export const areaLink = (slug) => `${window.location.origin}/area/${slug}`
