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
