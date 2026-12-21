// Aadhaar transaction types and fee split, same as the division's yearly report workbook.
// The database computes the stored amounts itself (trigger in supabase/schema.sql);
// these rates are only used to preview the amount while typing. Keep both in step.

export const COUNT_FIELDS = [
  { key: 'new_count', label: 'New enrolment', short: 'New', fee: 0 },
  { key: 'mbu_count', label: 'Mandatory (without amount)', short: 'MBU free', fee: 0 },
  { key: 'mbu_paid_count', label: 'Mandatory (with amount)', short: 'MBU paid', fee: 125 },
  { key: 'bio_count', label: 'Biometric update', short: 'Biometric', fee: 125 },
  { key: 'demo_count', label: 'Demographic update', short: 'Demographic', fee: 75 },
]

export const AMOUNT_FIELDS = [
  { key: 'gl_amount', label: 'Aadhaar GL (1201005500)', short: 'Aadhaar GL' },
  { key: 'cgst_amount', label: 'CGST (8661003300)', short: 'CGST' },
  { key: 'sgst_amount', label: 'SGST (8661003400)', short: 'SGST' },
  { key: 'amount', label: 'Total amount', short: 'Total amount' },
]

// ₹125 = 105 GL + 10 CGST + 10 SGST;  ₹75 = 63 GL + 6 CGST + 6 SGST
export function calcAmounts(c) {
  const n = (k) => Number(c?.[k] || 0)
  const at125 = n('mbu_paid_count') + n('bio_count')
  const at75 = n('demo_count')
  const gl_amount = 105 * at125 + 63 * at75
  const cgst_amount = 10 * at125 + 6 * at75
  const sgst_amount = cgst_amount
  return { gl_amount, cgst_amount, sgst_amount, amount: gl_amount + cgst_amount + sgst_amount }
}

export const countTotal = (c) => COUNT_FIELDS.reduce((a, f) => a + Number(c?.[f.key] || 0), 0)

export const rupees = (v) => `₹${Number(v || 0).toLocaleString('en-IN')}`

// Sum count and amount columns over entries.
export function sumEntries(entries) {
  const t = Object.fromEntries([...COUNT_FIELDS, ...AMOUNT_FIELDS].map((f) => [f.key, 0]))
  t.total = 0
  for (const e of entries) {
    for (const k of Object.keys(t)) t[k] += Number(e?.[k] || 0)
  }
  return t
}

// CSV columns for one entry (or a summed row).
export function entryColumns(e) {
  const row = {}
  for (const f of COUNT_FIELDS) row[f.label] = e?.[f.key] ?? ''
  row['Total transactions'] = e?.total ?? ''
  for (const f of AMOUNT_FIELDS) row[f.label] = e?.[f.key] ?? ''
  return row
}

// ---- Performance over a date range ----

export const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0)

export function daysInRange(from, to) {
  return Math.max(1, Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1)
}

// One row per station with its entries in the range summed.
export function officeRows(stations, entries) {
  const by = {}
  for (const e of entries) (by[e.station_ref] ||= []).push(e)
  return stations.map((o) => {
    const list = by[o.id] || []
    return {
      ...o, list, entry: list[list.length - 1] || null, days: list.length,
      camps: list.filter((e) => e.entry_place === 'Camp').length, t: sumEntries(list),
    }
  })
}

// Performance of a set of office rows over `days` days.
// updated = updated every day, missed = missed at least one day,
// nil = no transactions at all in the range (updated with 0, or not updated).
export function statsOf(rows, days, key = '') {
  const offices = rows.length
  const updatedDays = rows.reduce((a, r) => a + Math.min(r.days, days), 0)
  const full = rows.filter((r) => r.days >= days).length
  const nil = rows.filter((r) => !r.t.total).length
  return {
    key, offices, full, missed: offices - full, nil, active: offices - nil, updatedDays,
    updPct: pct(updatedDays, offices * days), perfPct: pct(offices - nil, offices),
    t: sumEntries(rows.map((r) => r.t)),
  }
}

export function groupStats(rows, keyOf, days) {
  const m = new Map()
  for (const r of rows) {
    const k = keyOf(r) || ''
    if (!m.has(k)) m.set(k, [])
    m.get(k).push(r)
  }
  return [...m].map(([k, list]) => statsOf(list, days, k)).sort((a, b) => String(a.key).localeCompare(String(b.key)))
}

// WhatsApp group message listing the offices that have not updated.
// `days` is the length of the range; over several days each line also says how many were missed.
export function notUpdatedText({ rows, label, where, link, days = 1 }) {
  const lines = rows.map((r, i) => `${i + 1}. ${r.office_name}${r.station_id ? ` (${r.station_id})` : ''}${r.sub_division ? ` - ${r.sub_division}` : ''}${days > 1 ? ` - missed ${days - r.days} day(s)` : ''}`)
  return `*Aadhaar not updated - ${label}*\n${where}\n\n${lines.join('\n')}\n\nPlease update here: ${link}`
}

// ---- Blocks of the WhatsApp images (see reportImage.js) ----

// Offices as names under their sub division, for the not-updated and nil lists.
export function officeListBlock(title, rows, days = 1) {
  const subs = [...new Set(rows.map((r) => r.sub_division || '—'))]
  return {
    title: `${title} (${rows.length})`,
    groups: subs.map((s) => ({ name: s, items: rows.filter((r) => (r.sub_division || '—') === s)
      .map((r) => `${r.office_name}${r.station_id ? ` (${r.station_id})` : ''}${days > 1 && r.days < days ? `: missed ${days - r.days} day(s)` : ''}`) })),
  }
}

export function officeFiguresBlock(title, rows, days) {
  const cells = (x) => [...COUNT_FIELDS.map((f) => x[f.key]), x.total, rupees(x.amount)]
  return {
    title, empty: 'Nothing to show', cols: ['Office', days === 1 ? 'Status' : '#Days updated', ...COUNT_FIELDS.map((f) => `#${f.short}`), '#Total', '#Amount'],
    rows: rows.map((r) => [
      { t: r.office_name, sub: [r.station_id, r.sub_division?.replace(/ sub[ -]?division$/i, '')].filter(Boolean).join(' · ') },
      days > 1 ? { t: `${r.days} / ${days}`, tone: r.days >= days ? 'ok' : 'bad' } : !r.days ? { t: 'Pending', tone: 'bad' } : r.t.total ? { t: 'Updated', tone: 'ok' } : { t: 'Nil', tone: 'warn' },
      ...(r.days ? cells(r.t) : []),
    ]),
    total: rows.length > 1 ? [`Total, ${rows.length} offices`, '', ...cells(sumEntries(rows.map((r) => r.t)))] : null,
  }
}

// ---- Daily upload report (typed into the other Aadhaar website) ----

// Mandatory biometric = free + paid; Other = everything that is neither new nor mandatory.
export const UPLOAD_FIELDS = [
  { key: 'new', label: 'New' },
  { key: 'mbu', label: 'MBU' },
  { key: 'other', label: 'Other' },
]

// One row per office for one day. An office with several kits (stations) gets their sum.
// `kits` counts the kits included, `updated` how many of them have an entry that day.
export function uploadRows(stations, entries) {
  const entryOf = Object.fromEntries(entries.map((e) => [e.station_ref, e]))
  const m = new Map()
  for (const s of stations) {
    const e = entryOf[s.id]
    if (!s.active && !e) continue
    if (!m.has(s.office_ref)) {
      m.set(s.office_ref, { id: s.office_ref, sub_division: s.sub_division, office_id: s.office_id, office_name: s.office_name, stations: [], kits: 0, updated: 0, new: 0, mbu: 0, other: 0 })
    }
    const r = m.get(s.office_ref)
    r.stations.push(s.station_id)
    r.kits++
    if (!e) continue
    r.updated++
    r.new += e.new_count
    r.mbu += e.mbu_count + e.mbu_paid_count
    r.other += e.total - e.new_count - e.mbu_count - e.mbu_paid_count
  }
  return [...m.values()]
}

// Sort rows by a saved list of ids; rows not in the list keep their own order, at the end.
export function applyOrder(rows, ids) {
  const pos = new Map((ids || []).map((id, i) => [id, i]))
  const at = (r) => pos.get(r.id) ?? Infinity
  return rows.slice().sort((a, b) => (at(a) === at(b) ? 0 : at(a) - at(b)))
}

// Move the item at `from` so that it ends up at index `to`.
export function moveItem(list, from, to) {
  const out = list.slice()
  const [x] = out.splice(from, 1)
  out.splice(Math.max(0, Math.min(to, out.length)), 0, x)
  return out
}
