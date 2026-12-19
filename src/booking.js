// Booking Analysis: reading the booking file and working out the reports.
import { readWorkbook, pick, pickNum, norm } from './excel'

const DAY = 86400000
const ms = (iso) => Date.parse(`${iso}T00:00:00Z`)
export const addDays = (iso, n) => new Date(ms(iso) + n * DAY).toISOString().slice(0, 10)
export const daysBetween = (from, to) => Math.round((ms(to) - ms(from)) / DAY) + 1
export const monthOf = (iso) => {
  const [y, m] = iso.split('-').map(Number)
  return [`${iso.slice(0, 7)}-01`, new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)]
}
export const prevMonthOf = (iso) => monthOf(addDays(monthOf(iso)[0], -1))

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const short = (iso) => `${iso.slice(8)} ${MON[Number(iso.slice(5, 7)) - 1]}`
export const monthName = (iso) => `${MON[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`
export const spanLabel = (from, to) => {
  if (from === to) return short(from)
  return from.slice(0, 7) === to.slice(0, 7) ? `${from.slice(8)}–${short(to)}` : `${short(from)} – ${short(to)}`
}

/* ---------- reading the file ---------- */

const realDate = (y, m, d) => {
  const iso = `${String(y).length === 2 ? `20${y}` : y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
  const t = Date.parse(`${iso}T00:00:00Z`)
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === iso ? iso : ''
}

// "Booking 01.11.26-30.11.26.csv" -> the whole period, "Booking 18-12-2026.csv" -> that day. Only a suggestion; the user confirms it.
export function datesFromName(name) {
  const out = []
  const re = /(?<!\d)(?:(\d{4})[._-](\d{1,2})[._-](\d{1,2})|(\d{1,2})[._-](\d{1,2})[._-](\d{4}|\d{2}))(?!\d)/g
  for (const m of name.matchAll(re)) {
    const d = m[1] ? realDate(m[1], m[2], m[3]) : realDate(m[6], m[5], m[4])
    if (d) out.push(d)
  }
  if (!out.length) return { from: '', to: '' }
  const [from, to = from] = out.slice(0, 2).sort()
  return { from, to }
}

const MONEY = [['postage', 'postage'], ['vas', 'vas'], ['tax', 'tax'], ['fm_charges', 'fm-charges'], ['ps_charges', 'ps-charges'], ['ss_charges', 'ss-charges'], ['total_amount', 'total_amount']]
const NEEDED = ['office-id', 'product-name', 'article-count', 'postage', 'total_amount']
const round2 = (n) => Math.round(n * 100) / 100

export async function readBookingFile(file) {
  const sheets = Object.values(await readWorkbook(file))
  const data = sheets.find((s) => s.length && NEEDED.every((h) => Object.keys(s[0]).some((k) => norm(k) === norm(h))))
  if (!data) throw new Error(`Not a booking file. Columns needed: ${NEEDED.join(', ')}`)
  const map = new Map()
  const divisions = new Set()
  for (const [i, r] of data.entries()) {
    const office_id = pick(r, 'office-id')
    const product = pick(r, 'product-name')
    if (!office_id && !product) continue // blank or total line
    const count = pick(r, 'article-count').replace(/,/g, '')
    if (!office_id || !product || !/^\d+(\.0+)?$/.test(count)) throw new Error(`Row ${i + 2}: office-id, product-name or article-count is wrong`)
    if (pick(r, 'division-name')) divisions.add(pick(r, 'division-name'))
    const articles = Number(count)
    const weight = pickNum(r, 'avg-weight')
    const key = `${office_id}|${norm(product)}`
    const e = map.get(key) || { office_id, office_name: pick(r, 'office-name'), sub_division: pick(r, 'sub-division-name'), product, articles: 0, avg_weight: 0, ...Object.fromEntries(MONEY.map(([k]) => [k, 0])) }
    const n = e.articles + articles
    e.avg_weight = n ? round2((e.avg_weight * e.articles + weight * articles) / n) : weight
    e.articles = n
    for (const [k, h] of MONEY) e[k] = round2(e[k] + pickNum(r, h))
    map.set(key, e)
  }
  const rows = [...map.values()]
  if (!rows.length) throw new Error('The file has no booking rows')
  const sum = (k) => round2(rows.reduce((a, r) => a + r[k], 0))
  return { rows, divisions: [...divisions], offices: new Set(rows.map((r) => r.office_id)).size, articles: sum('articles'), total_amount: sum('total_amount') }
}

// First word is enough: "Perambalur" and "Perambalur Division" are the same.
export const sameDivision = (a, b) => norm(String(a).split(/\s+/)[0]) === norm(String(b).split(/\s+/)[0])

// How the dates clash with what is stored: `inside` can be replaced, `across` cannot be split.
export function clashes(uploads, from, to) {
  const hit = uploads.filter((u) => u.from_date <= to && u.to_date >= from)
  const inside = hit.filter((u) => u.from_date >= from && u.to_date <= to)
  return { inside, across: hit.filter((u) => !inside.includes(u)) }
}

/* ---------- reports ---------- */

export const GROUPS = [
  ['all', 'All products'],
  ['letters', 'Speed Post documents & letters'],
  ['parcel', 'Parcels (inland)'],
  ['intl', 'International'],
]
export const groupOf = (product) => (/international/i.test(product) ? 'intl' : /parcel/i.test(product) ? 'parcel' : 'letters')
// filter: a group key, or "p:<product name>"
export const matches = (filter, product) => filter === 'all' || (filter.startsWith('p:') ? product === filter.slice(2) : groupOf(product) === filter)
export const filterLabel = (filter) => (filter.startsWith('p:') ? filter.slice(2) : GROUPS.find(([k]) => k === filter)?.[1] || '')

// What a chosen period really holds. An upload reaching outside the period is left out, because it has no day-wise split.
export function coverage(uploads, from, to, lastDay) {
  const { inside, across } = clashes(uploads, from, to)
  const days = inside.reduce((a, u) => a + daysBetween(u.from_date, u.to_date), 0)
  const end = to < lastDay ? to : lastDay
  const missing = []
  for (let d = from; d <= end; d = addDays(d, 1)) if (![...inside, ...across].some((u) => u.from_date <= d && u.to_date >= d)) missing.push(d)
  return { used: inside, across, days, missing }
}

// [d1, d2, d3, d7] -> ["01–03 Dec", "07 Dec"]
export function joinDays(days) {
  const runs = []
  for (const d of days) {
    const last = runs[runs.length - 1]
    if (last && addDays(last[1], 1) === d) last[1] = d
    else runs.push([d, d])
  }
  return runs.map(([a, b]) => spanLabel(a, b))
}

const TYPE = { HPO: 'HO', SPO: 'SO', BPO: 'BO' }
const typeFromName = (n) => (/\bh\.?\s?o\b/i.test(n) ? 'HO' : /\bb\.?\s?o\b/i.test(n) ? 'BO' : 'SO')

export const growth = (now, before) => (before > 0 ? ((now - before) / before) * 100 : null)

// One line per office: the office master plus any booking office missing from it.
export function officeLines(master, totals, before, filter, money, days, beforeDays) {
  const map = new Map()
  for (const o of master) if (TYPE[o.office_type]) map.set(o.office_id, { id: o.office_id, name: o.office_name, sub: o.sub_division || '—', type: TYPE[o.office_type], known: true, articles: 0, amount: 0, prev: 0 })
  const line = (r) => {
    if (!map.has(r.office_id)) {
      const m = master.find((o) => o.office_id === r.office_id)
      map.set(r.office_id, { id: r.office_id, name: m?.office_name || r.office_name, sub: m?.sub_division || r.sub_division || '—', type: typeFromName(r.office_name), known: !!m, articles: 0, amount: 0, prev: 0 })
    }
    return map.get(r.office_id)
  }
  for (const r of totals) { const l = line(r); if (matches(filter, r.product)) { l.articles += Number(r.articles); l.amount += Number(r[money]) } }
  for (const r of before) { const l = line(r); if (matches(filter, r.product)) l.prev += Number(r.articles) }
  return [...map.values()].map((l) => {
    const perDay = days ? l.articles / days : 0
    const prevDay = beforeDays ? l.prev / beforeDays : 0
    return { ...l, perDay, prevDay, change: beforeDays ? growth(perDay, prevDay) : null }
  })
}

export function productLines(totals, before, filter, money, days, beforeDays) {
  const map = new Map()
  const line = (p) => { if (!map.has(p)) map.set(p, { product: p, articles: 0, amount: 0, prev: 0, offices: new Set() }); return map.get(p) }
  for (const r of totals) if (matches(filter, r.product)) {
    const l = line(r.product)
    l.articles += Number(r.articles); l.amount += Number(r[money]); if (Number(r.articles) > 0) l.offices.add(r.office_id)
  }
  for (const r of before) if (matches(filter, r.product)) line(r.product).prev += Number(r.articles)
  return [...map.values()].map((l) => ({
    ...l, offices: l.offices.size, perDay: days ? l.articles / days : 0,
    change: beforeDays ? growth(days ? l.articles / days : 0, l.prev / beforeDays) : null,
  })).sort((a, b) => b.amount - a.amount || a.product.localeCompare(b.product))
}

export function subLines(offices) {
  const map = new Map()
  for (const o of offices) {
    const s = map.get(o.sub) || { sub: o.sub, offices: 0, nil: 0, articles: 0, amount: 0, perDay: 0, prevDay: 0, nilBy: { HO: [0, 0], SO: [0, 0], BO: [0, 0] } }
    s.offices += 1; s.articles += o.articles; s.amount += o.amount; s.perDay += o.perDay; s.prevDay += o.prevDay
    s.nilBy[o.type][0] += 1
    if (!o.articles) { s.nil += 1; s.nilBy[o.type][1] += 1 }
    map.set(o.sub, s)
  }
  return [...map.values()].map((s) => ({ ...s, change: growth(s.perDay, s.prevDay) })).sort((a, b) => a.sub.localeCompare(b.sub))
}
