import { norm } from './excel'
import { errMsg } from './utils'

export const REASONS = ['Missent', 'Wrong pincode', 'Insufficient address', 'Addressee moved']

export const missentLink = (slug) => `${window.location.origin}/missent/${slug}`

export const missentErr = (e) => (['PGRST205', 'PGRST202', '42P01'].includes(e?.code)
  ? 'The Missent & Redirection database is not up to date. Run supabase/missent.sql in the Supabase SQL Editor, then refresh.'
  : /failed to fetch|load failed|networkerror/i.test(e?.message) ? 'No internet connection. Check the network and try again.' : errMsg(e))

// ---- Article numbers (same check as article_no_ok in supabase/missent.sql) ----

// Text typed, scanned or pasted -> article numbers. "ET 910267382 IN" and lists split by comma, space or line both work.
export function splitArticles(text) {
  const joined = String(text).toUpperCase().replace(/([A-Z]{2})[ \t]*(\d(?:[ \t]?\d){8})[ \t]*([A-Z]{2})(?![A-Z0-9])/g, (_, a, d, c) => ` ${a}${d.replace(/\s/g, '')}${c} `)
  return joined.split(/[\s,;]+/).filter(Boolean)
}

// '' when correct, otherwise what is wrong.
export function articleProblem(no) {
  const m = /^[A-Z]{2}(\d+)[A-Z]{2}$/.exec(no)
  if (!m) return 'must be 2 letters, 9 digits, 2 letters'
  if (m[1].length !== 9) return `has ${m[1].length} digits, needs 9`
  const sum = [8, 6, 4, 2, 3, 5, 9, 7].reduce((a, w, i) => a + w * Number(m[1][i]), 0)
  const c = 11 - (sum % 11)
  return (c === 10 ? 0 : c === 11 ? 5 : c) === Number(m[1][8]) ? '' : 'has a wrong digit, check it again'
}

// ---- Pincode list: only office types PO and HO are taken ----

export function parsePincodes(rows) {
  const at = rows.slice(0, 20).findIndex((r) => ['officename', 'pincode', 'officetype'].every((h) => r.some((c) => norm(c) === h)))
  if (at < 0) throw new Error('The file needs the columns officename, pincode and officetype')
  const head = rows[at].map(norm)
  const col = (...names) => head.findIndex((h) => names.includes(h))
  const C = { name: col('officename'), pin: col('pincode'), type: col('officetype'), delivery: col('delivery', 'deliverystatus'), division: col('divisionname'), circle: col('circlename'), district: col('district'), state: col('statename', 'state') }
  const get = (r, i) => (i < 0 ? '' : String(r[i] ?? '').trim())
  const out = new Map()
  let total = 0, other = 0, bad = 0
  for (const r of rows.slice(at + 1)) {
    total += 1
    const office_type = get(r, C.type).toUpperCase()
    if (office_type !== 'PO' && office_type !== 'HO') { other += 1; continue }
    const office_name = get(r, C.name), pincode = get(r, C.pin)
    if (!office_name || !/^[1-9]\d{5}$/.test(pincode)) { bad += 1; continue }
    out.set(`${office_name}|${pincode}`, {
      office_name, pincode, office_type, delivery: !/^non/i.test(get(r, C.delivery)),
      division_name: get(r, C.division), circle_name: get(r, C.circle), district: get(r, C.district), state_name: get(r, C.state),
    })
  }
  const list = [...out.values()]
  if (!list.length) throw new Error('No PO or HO offices were found in this file')
  const ho = list.filter((o) => o.office_type === 'HO').length
  return { list, total, other, bad, repeated: total - other - bad - list.length, ho, po: list.length - ho }
}

// ---- Report ----

export const byOffice = (a, b) => String(a.office_name || '').trim().localeCompare(String(b.office_name || '').trim(), 'en', { sensitivity: 'base', numeric: true })

// One row per office with its articles and days updated in the range, in order of office name.
export function missentRows(offices, days, articles) {
  const count = (list) => list.reduce((m, x) => m.set(x.office_ref, (m.get(x.office_ref) || 0) + 1), new Map())
  const d = count(days), a = count(articles)
  return offices.filter((o) => (o.active && ['HPO', 'SPO'].includes(o.office_type.trim().toUpperCase())) || d.has(o.id))
    .map((o) => ({ ...o, days: d.get(o.id) || 0, articles: a.get(o.id) || 0 })).sort(byOffice)
}

// Status of one row of missentRows over a range of days.
export const missentStatus = (r, days) => (r.days >= days ? (r.articles ? 'Updated' : 'Nil') : days === 1 ? 'Not updated' : `Missed ${days - r.days} day(s)`)

export function countBy(list, keyOf) {
  const m = new Map()
  for (const x of list) m.set(keyOf(x), (m.get(keyOf(x)) || 0) + 1)
  return [...m].map(([key, n]) => ({ key, n })).sort((a, b) => b.n - a.n || a.key.localeCompare(b.key))
}

export function missentReminder({ rows, label, where, link, days = 1 }) {
  const lines = rows.map((r, i) => `${i + 1}. ${r.office_name}${r.sub_division ? ` - ${r.sub_division}` : ''}${days > 1 ? ` - missed ${days - r.days} day(s)` : ''}`)
  return `*Missent & Redirection not updated - ${label}*\n${where}\n\n${lines.join('\n')}\n\nPlease enter the articles, or mark Nil: ${link}`
}
