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
