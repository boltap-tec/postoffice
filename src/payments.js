// Digital Payments: reading the Booking Paymentwise Report and comparing cash with digital. Nothing is saved.
import { readRows, norm } from './excel'

const round2 = (v) => Math.round(v * 100) / 100
const num = (v) => { const x = Number(String(v ?? '').replace(/,/g, '')); return Number.isFinite(x) ? x : 0 }

// The columns of the report format: Cash, QR Scan (DQR) and SBI (every SBIPOS / SBIEPAY column together). All others are not counted.
export const kindOf = (mode) => (/^cash$/i.test(mode) ? 'cash' : /^dqr/i.test(mode) ? 'qr' : /^sbi/i.test(mode) ? 'sbi' : 'other')
export const pct = (r) => (r.total ? (r.digital / r.total) * 100 : null)

const BLANK = { cash: 0, qr: 0, sbi: 0, other: 0, digital: 0, total: 0, cashAmt: 0, digitalAmt: 0 }
function add(to, r) {
  for (const k of Object.keys(BLANK)) to[k] = round2(to[k] + r[k])
  return to
}
export const totalOf = (rows) => rows.reduce(add, { ...BLANK })

// One line per division or sub division, lowest digital share first.
export function groupBy(rows, key) {
  const map = new Map()
  for (const r of rows) {
    if (!map.has(r[key])) map.set(r[key], { ...BLANK, name: r[key], offices: 0, cashOffices: 0 })
    const g = add(map.get(r[key]), r)
    if (r.total) g.offices += 1
    if (r.cash) g.cashOffices += 1
  }
  return [...map.values()].sort((a, b) => (pct(a) ?? 101) - (pct(b) ?? 101) || a.name.localeCompare(b.name))
}

export async function readPaymentFile(file) {
  return parsePayments(await readRows(file))
}

export function parsePayments(raw) {
  const at = raw.findIndex((r) => r.some((c) => norm(c) === 'cashcnt') && r.some((c) => norm(c) === 'officename'))
  if (at < 0) throw new Error('Not a Booking Paymentwise Report. It must have the columns Office Name, Cash (Cnt) and DQR Scan (Cnt).')
  const heads = raw[at].map((h) => String(h ?? '').trim())
  const col = (name) => heads.findIndex((h) => norm(h) === norm(name))
  const modes = heads.flatMap((h, cnt) => {
    const name = /^(.*?)\s*\(cnt\)$/i.exec(h)?.[1]
    return name ? [{ name, kind: kindOf(name), cnt, amt: col(`${name} (Amt)`), count: 0, amount: 0 }] : []
  })
  if (!modes.some((m) => m.kind === 'qr')) throw new Error('The column DQR Scan (Cnt) is missing in this file')

  const at2 = { id: col('Office ID'), name: col('Office Name'), sub: col('Sub Division Name'), division: col('Division Name'), product: col('Product') }
  const text = (r, k) => (at2[k] < 0 ? '' : String(r[at2[k]] ?? '').trim())
  let lines = raw.slice(at + 1).filter((r) => text(r, 'name'))
  // A file with product lines as well as "All Products" would count everything twice.
  const all = lines.filter((r) => /^all products$/i.test(text(r, 'product')))
  if (all.length) lines = all

  const offices = new Map()
  let summary = null
  for (const r of lines) {
    const v = { ...BLANK }
    const isSummary = !text(r, 'id')
    for (const m of modes) {
      const count = num(r[m.cnt]), amount = m.amt < 0 ? 0 : num(r[m.amt])
      v[m.kind] += count
      if (m.kind === 'cash') v.cashAmt += amount
      else if (m.kind !== 'other') v.digitalAmt += amount
      if (!isSummary) { m.count += count; m.amount = round2(m.amount + amount) }
    }
    v.digital = v.qr + v.sbi
    v.total = v.cash + v.digital
    if (isSummary) { if (/summary/i.test(text(r, 'name'))) summary = v; continue }
    const id = text(r, 'id')
    if (!offices.has(id)) {
      offices.set(id, { ...BLANK, id, name: text(r, 'name'), sub: text(r, 'sub') || '—', division: text(r, 'division').replace(/\s+division$/i, '') || '—' })
    }
    add(offices.get(id), v)
  }
  const rows = [...offices.values()]
  if (!rows.length) throw new Error('The file has no office rows')
  const total = totalOf(rows)
  // The report's own summary line must agree with its offices, or the file is incomplete.
  const mismatch = !!summary && ['cash', 'qr', 'sbi', 'other'].some((k) => summary[k] !== total[k])
  return { rows, total, mismatch, modes: modes.map(({ name, kind, count, amount }) => ({ name, kind, count, amount })) }
}
