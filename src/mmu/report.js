// MMU Daily Report — browser port of make_report.py.
// Everything runs on the user's device: files are read, reports built and downloaded locally.
// Nothing is uploaded or saved to Supabase.
import { norm } from '../excel.js'

// ---------------- reading files ----------------

// Turns a 2D array (first row = headers) into objects.
function toObjects(rows) {
  const clean = rows.filter((r) => r && r.some((c) => c !== null && c !== undefined && String(c).trim() !== ''))
  if (!clean.length) return []
  const heads = clean[0].map((h) => String(h ?? '').trim())
  return clean.slice(1).map((r) => Object.fromEntries(heads.map((h, i) => [h, r[i] ?? null])))
}

// Portal ".xls" downloads are usually HTML tables, so those are read too.
function htmlTable(text) {
  const doc = new DOMParser().parseFromString(text, 'text/html')
  const table = doc.querySelector('table')
  if (!table) throw new Error('no table found')
  return toObjects([...table.rows].map((tr) => [...tr.cells].map((c) => c.textContent.trim())))
}

export async function readTable(file) {
  const name = file.name.toLowerCase()
  const head = new Uint8Array(await file.slice(0, 4).arrayBuffer())
  const isZip = head[0] === 0x50 && head[1] === 0x4b // xlsx (even if named .xls)
  const isOle = head[0] === 0xd0 && head[1] === 0xcf // genuine old .xls
  if (isZip) {
    const { default: readExcelFile } = await import('read-excel-file/browser')
    const sheets = await readExcelFile(file)
    return toObjects(sheets[0].data)
  }
  if (isOle) throw new Error(`${file.name} is an old binary .xls — open it in Excel and "Save As" .xlsx or .csv`)
  const text = await file.text()
  if (/^\s*(<html|<!doctype|<table|<\?xml)/i.test(text.slice(0, 600)) || /<table/i.test(text.slice(0, 2000))) return htmlTable(text)
  const Papa = (await import('papaparse')).default // anything else is treated as CSV
  return toObjects(Papa.parse(text.replace(/^﻿/, ''), { skipEmptyLines: true }).data)
}

// Value of a column by header (case / space / dash / underscore insensitive).
function col(row, name) {
  const want = norm(name)
  for (const k of Object.keys(row)) if (norm(k) === want) return row[k]
  return undefined
}
const num = (v) => {
  const n = Number(String(v ?? '').replace(/,/g, '').trim())
  return Number.isFinite(n) ? n : 0
}
const idKey = (v) => {
  const n = Number(String(v ?? '').replace(/,/g, '').trim())
  return Number.isFinite(n) && n > 0 ? String(Math.round(n)) : ''
}

// Office Details rows (public.offices: office_id, office_type, sub_division) -> master
// { division, offices: { id: [subDiv, officeType] }, count, skipped }.
// Offices without a Sub Division can't be placed in any table, so they are left out.
export function masterFromOffices(rows, divisionName) {
  const offices = {}
  let skipped = 0
  for (const o of rows) {
    const id = idKey(o.office_id)
    const sub = String(o.sub_division ?? '').trim()
    if (!id || !sub) { skipped++; continue }
    offices[id] = [sub, String(o.office_type ?? '').trim().toUpperCase()]
  }
  const name = String(divisionName || '').trim()
  return {
    division: /division$/i.test(name) ? name : `${name} Division`, // titles read "MMU Perambalur Division"
    offices, count: Object.keys(offices).length, skipped,
  }
}

// The five daily files. Each is recognised from its file name.
export const INPUTS = [
  { key: 'parcel', label: 'PARCEL D+0', match: /parcel/i },
  { key: 'speed', label: 'SPEED D+0', match: /speed/i },
  { key: 'dss', label: 'DSS APP', match: /dss/i },
  { key: 'cod', label: 'COD collection', match: /cod/i },
  { key: 'letter', label: 'Letter box', match: /letter/i },
]
export const guessInput = (name) => INPUTS.find((i) => i.match.test(name))?.key

const T_PARCEL = 'Delivery Transit Analysis- All Parcels'
const T_SPEED = 'Delivery Transit Analysis- Speed Documents'
const T_DSS = 'IMA/DSS app used for returns'
const T_COD = 'Digital Transaction on COD report'
const T_LB = 'Letter Box Statement'

// rows -> office-level records { id, Office, SubDiv, A, B, ... } (offices not in master are dropped)
function attach(rows, idCol, master, nameCol, a, b) {
  const out = []
  for (const r of rows) {
    const id = idKey(col(r, idCol))
    const m = master.offices[id]
    if (!m) continue
    out.push({ id, SubDiv: m[0], IsBO: m[1] === 'BPO', Office: String(col(r, nameCol) ?? '').trim(), A: num(col(r, a)), B: b(r) })
  }
  return out
}

function transit(rows, master) {
  return rows.flatMap((r) => {
      const id = idKey(col(r, 'office_id'))
      const m = master.offices[id]
      if (!m) return []
      const Received = num(col(r, 'Received')), Del = num(col(r, 'D0 Delivered')),
        Red = num(col(r, 'D0 Redirected')), Ret = num(col(r, 'D0 Returned'))
      return [{ id, SubDiv: m[0], IsBO: m[1] === 'BPO', Office: String(col(r, 'Office Name') ?? '').trim(),
        Received, Del, Red, Ret, A: Received, B: Del + Red + Ret }]
    })
}

// Returns { title: { h1, h2, req, d } } in report order.
export function buildTables(files, master) {
  const t = {}
  t[T_PARCEL] = { h1: 'Received', h2: 'Del+Red+Rts', req: 95, d: transit(files.parcel, master) }
  t[T_SPEED] = { h1: 'Received', h2: 'Del+Red+Rts', req: 95, d: transit(files.speed, master) }
  t[T_DSS] = { h1: 'PDMS', h2: 'DSS', req: 100,
    d: attach(files.dss, 'office_id', master, 'office_name', 'total_pdm_art_count', (r) => num(col(r, 'total_dss_art_count'))) }
  t[T_COD] = { h1: 'COD del.', h2: 'Digital trnx.', req: 90,
    d: attach(files.cod, 'Office ID', master, 'Office Name', 'Total COD Count', (r) => num(col(r, 'COD Digital Count'))) }
  t[T_LB] = { h1: 'Total LB', h2: 'updated LB', req: 100,
    d: attach(files.letter, 'office-id', master, 'office-name', 'total-letterboxes', (r) => num(col(r, 'total-cleared'))) }
  for (const [k, v] of Object.entries(t)) if (!v.d.length) throw new Error(`"${k}": no rows matched the master office list — check the file`)
  return t
}

// ---------------- calculations ----------------

export const pct = (a, b) => (a ? Math.round((b / a) * 10000) / 100 : 0)
const sortBy = (arr, ...keys) => [...arr].sort((x, y) => {
  for (const [k, dir] of keys) { const c = x[k] < y[k] ? -1 : x[k] > y[k] ? 1 : 0; if (c) return c * dir }
  return 0
})

function groupSum(d, keys, cols) {
  const m = new Map()
  for (const r of d) {
    const k = keys.map((x) => r[x]).join('\u0001')
    let g = m.get(k)
    if (!g) { g = Object.fromEntries(keys.map((x) => [x, r[x]])); cols.forEach((c) => (g[c] = 0)); m.set(k, g) }
    cols.forEach((c) => (g[c] += r[c]))
  }
  return [...m.values()]
}

function bySubdiv(d, subdivs, cols) {
  const g = Object.fromEntries(groupSum(d, ['SubDiv'], cols).map((r) => [r.SubDiv, r]))
  return subdivs.map((s) => g[s] || { SubDiv: s, ...Object.fromEntries(cols.map((c) => [c, 0])) })
}

// ---------------- colours ----------------
const hex3 = (c) => c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('').toUpperCase()
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t)
function scale3(v, lo, hi, red, yel, grn, same) {
  if (hi === lo) return hex3(same)
  let t = (v - lo) / (hi - lo)
  return hex3(t <= 0.5 ? mix(red, yel, t * 2) : mix(yel, grn, (t - 0.5) * 2))
}
const scaleColor = (v, lo, hi) => scale3(v, lo, hi, [0xf2, 0x8b, 0x82], [0xff, 0xe0, 0x8a], [0x81, 0xc9, 0x95], [0x81, 0xc9, 0x95])
const d0Color = (v, lo, hi) => scale3(v, lo, hi, [0xf8, 0x69, 0x6b], [0xff, 0xeb, 0x84], [0x63, 0xbe, 0x7b], [0x63, 0xbe, 0x7b])
function targetColor(v, req = 95) {
  if (v >= req) return '81C995'
  return hex3(mix([0xf2, 0x8b, 0x82], [0xff, 0xd9, 0x66], Math.max(v, 0) / req))
}

const NAVY = '1F3864', BLUE = '2E75B6', LIGHT = 'DDEBF7', GOLD = 'FFD966', LOW = 'F28B82'
const ZEBRA = ['FFFFFF', 'F2F6FB']
const GOOD_FILL = 'C6EFCE', GOOD_TEXT = '006100', BAD_FILL = 'FFC7CE', BAD_TEXT = '9C0006'
const DEL_TEXT = '1E7B34', REDIR_TEXT = '7030A0', RTN_TEXT = 'C00000'
const TH_SECTION = { title: BLUE, head: LIGHT, headText: NAVY }
const TH_BO = { title: NAVY, head: BLUE }
const TH_EXBO = { title: '0E4D5C', head: '17869A' }
const TH_RTN = { title: '7B2D0A', head: 'C55A11', bar: 'F8B98B' }
const TH_RED = { title: '3B1F6B', head: '7030A0', bar: 'C9A7E8' }

const row = (vals, fills, colors, bold = false) =>
  ({ vals, fills: fills || vals.map(() => null), colors: colors || vals.map(() => null), bold })

// A "block" is one titled table. The same blocks are drawn on screen, in Excel and in the PNG.
// { title, heads, rows, theme, bar (column with data bar | null), pct (Set of 0.00 columns) }

function summaryBlocks(tables, subdivs, divShort) {
  return Object.entries(tables).map(([title, { h1, h2, req, d }]) => {
    let g = bySubdiv(d, subdivs, ['A', 'B']).map((r) => ({ ...r, P: pct(r.A, r.B) }))
    g = sortBy(g, ['P', -1])
    const lo = Math.min(...g.map((r) => r.P)), hi = Math.max(...g.map((r) => r.P))
    const rows = g.map((r, k) => row([r.SubDiv, r.A, r.B, r.P], [...Array(3).fill(ZEBRA[k % 2]), scaleColor(r.P, lo, hi)]))
    const ta = g.reduce((s, r) => s + r.A, 0), tb = g.reduce((s, r) => s + r.B, 0)
    rows.push(row([divShort, ta, tb, pct(ta, tb)], Array(4).fill(GOLD), Array(4).fill(NAVY), true))
    return { title, heads: ['Name of the Sub Division', h1, h2, `Rq ${req}%`], rows, theme: TH_SECTION, bar: null, pct: new Set([3]) }
  })
}

function officeBlocks(tables) {
  const names = ['Parcel', 'Speed', 'DSS', 'COD', 'Letter Box']
  return Object.entries(tables).map(([title, { h1, h2, req, d }], i) => {
    let g = groupSum(d, ['SubDiv', 'Office'], ['A', 'B']).map((r) => ({ ...r, P: pct(r.A, r.B) }))
    g = sortBy(g, ['P', 1], ['SubDiv', 1], ['Office', 1])
    const rows = g.map((r) => row([r.SubDiv, r.Office, r.A, r.B, r.P], [null, null, null, null, r.P < req ? LOW : null]))
    return { sheet: `${names[i]} Office-wise`, block: { title: `${title} - Office wise`, heads: ['Sub Division', 'Office', h1, h2, `Rq ${req}%`],
      rows, theme: { title: NAVY, head: LIGHT, headText: NAVY }, bar: null, pct: new Set([4]) } }
  })
}

export const BOTTOM_HEADS = ['S.No', 'Name of the Office', 'Sub Division', 'Received', 'Del+Red+Rts', 'Pending', '%']
function bottomList(d, n = 15) {
  const g = groupSum(d, ['Office', 'SubDiv'], ['A', 'B']).map((r) => ({ ...r, Pend: r.A - r.B, P: pct(r.A, r.B) })).filter((r) => r.P < 100)
  return sortBy(g, ['P', 1], ['Pend', -1], ['A', -1]).slice(0, n)
}
function bottomBlock(label, d, n = 15) {
  const rows = bottomList(d, n).map((r, k) => row([k + 1, r.Office, r.SubDiv, r.A, r.B, r.Pend, r.P],
    [...Array(6).fill(ZEBRA[k % 2]), targetColor(r.P)]))
  return { title: `${label} - Bottom ${n} Offices`, heads: BOTTOM_HEADS, rows, theme: TH_SECTION, bar: null, pct: new Set([6]),
    empty: 'All offices achieved 100%' }
}

const D0_HEADS = ['Sub Division Name', 'Received', 'D0 Delivered', 'D0 Delivered %', 'D0 Redirected',
  'D0 Redirected %', 'D0 Returned', 'D0 Returned %', 'D0(D+R+R)%']
const D0_COLS = ['Received', 'Del', 'Red', 'Ret']

function d0Table(d, subdivs, bo) {
  const calc = (r) => ({ ...r, DelP: pct(r.Received, r.Del), RedP: pct(r.Received, r.Red), RetP: pct(r.Received, r.Ret),
    TotP: pct(r.Received, r.Del + r.Red + r.Ret) })
  const body = bySubdiv(d.filter((r) => r.IsBO === bo), subdivs, D0_COLS).map(calc)
  const total = calc(Object.fromEntries(D0_COLS.map((c) => [c, body.reduce((s, r) => s + r[c], 0)])))
  return { body: sortBy(body, ['TotP', -1]), total }
}
const d0Vals = (name, r) => [name, r.Received, r.Del, r.DelP, r.Red, r.RedP, r.Ret, r.RetP, r.TotP]

function d0Rows({ body, total }, divShort) {
  const lo = Math.min(...body.map((r) => r.TotP)), hi = Math.max(...body.map((r) => r.TotP))
  const txt = [null, null, null, DEL_TEXT, null, REDIR_TEXT, null, RTN_TEXT, null]
  const rows = body.map((r, k) => {
    const good = r.TotP >= total.TotP
    return row(d0Vals(r.SubDiv, r), [good ? GOOD_FILL : BAD_FILL, ...Array(7).fill(ZEBRA[k % 2]), d0Color(r.TotP, lo, hi)],
      [good ? GOOD_TEXT : BAD_TEXT, ...txt.slice(1)])
  })
  rows.push(row(d0Vals(divShort, total), Array(9).fill(GOLD), Array(9).fill(NAVY), true))
  return rows
}

function topBlock(d, key, what, label, dt, th, txt, n = 15) {
  let g = groupSum(d, ['Office', 'SubDiv'], ['Received', key]).filter((r) => r[key] > 0).map((r) => ({ ...r, P: pct(r.Received, r[key]) }))
  g = sortBy(g, [key, -1], ['P', -1]).slice(0, n)
  const nm = key === 'Ret' ? 'D0 Returned' : 'D0 Redirected'
  return { title: `TOP ${n} ${what} OFFICES - ${label} (ALL OFFICES) DT ${dt}`,
    heads: ['S.No', 'Name of the Office', 'Sub Division', 'Received', nm, `${nm} %`],
    rows: g.map((r, k) => row([k + 1, r.Office, r.SubDiv, r.Received, r[key], r.P], Array(6).fill(ZEBRA[k % 2]), [null, null, '595959', null, txt, txt])),
    theme: th, bar: 4, pct: new Set([5]) }
}

// Delivery Performance (targets) ----------------
const DP_HEADS = ['Name of the Sub Division', 'Received', 'D0 Delivered', 'D0 Delivered %', 'D0 Redirected',
  'D0 Redirected % <2%', 'D0 Returned', 'D0 Returned % <2%', 'D0 (D+R+R) % >98%']
const DP_TARGETS = { 5: (v) => v < 2, 7: (v) => v < 2, 8: (v) => v >= 98 }
const DP_OTHER = [[T_DSS, { title: '1E5631', head: '2E8B57' }], [T_COD, { title: '7F6000', head: 'BF9000' }], [T_LB, { title: '6B2350', head: 'A0457E' }]]
export const DP_WIDTHS = [330, 130, 170, 190, 175, 220, 165, 210, 210]

function dpRows({ body, total }, divShort) {
  const style = (vals, base, mark) => {
    const fills = Array(9).fill(base), colors = [null, null, null, DEL_TEXT, null, null, null, null, null]
    for (const [c, ok] of Object.entries(DP_TARGETS)) {
      const good = ok(vals[c]); colors[c] = good ? GOOD_TEXT : BAD_TEXT
      if (mark) fills[c] = good ? GOOD_FILL : BAD_FILL
    }
    return [fills, colors]
  }
  const rows = body.map((r, k) => {
    const vals = d0Vals(r.SubDiv, r), [f, c] = style(vals, ZEBRA[k % 2], true); c[0] = NAVY
    return row(vals, f, c)
  })
  const vals = d0Vals(divShort, total), [f, c] = style(vals, GOLD, false)
  rows.push(row(vals, f, c.map((x) => x || NAVY), true))
  return rows
}

// ---------------- the whole report ----------------
const fmt = (d, sep) => d.split('-').reverse().join(sep) // yyyy-mm-dd -> dd-mm-yyyy
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const fmtLong = (d) => { const [y, m, day] = d.split('-'); return `${day}-${MON[+m - 1]}-${y}` }

// Returns a list of outputs. Each has blocks (for screen + PNG) and xlsx sheets (or null).
export function buildReport(files, master, isoDate) {
  const tables = buildTables(files, master)
  const subdivs = [...new Set(Object.values(master.offices).map((o) => o[0]))].sort()
  const division = master.division
  const divShort = division.replace(/ Division$/i, '').toUpperCase() + ' DIV'
  const day = fmt(isoDate, '-'), dt = fmt(isoDate, '.'), long = fmtLong(isoDate)
  const parts = [['SPEED DOC', 'Speed', 'Speed Post', T_SPEED], ['PARCEL', 'Parcel', 'Parcel', T_PARCEL]]

  const summary = summaryBlocks(tables, subdivs, divShort)
  const offices = officeBlocks(tables)
  const d0 = parts.map(([label, short, , key]) => {
    const d = tables[key].d
    return {
      label, short,
      d0: [[true, 'AT BO', TH_BO], [false, 'EX BO', TH_EXBO]].map(([bo, where, th]) => ({
        title: `D+0 ANALYSIS FOR ${label} ${where} DT ${dt}`, heads: D0_HEADS, rows: d0Rows(d0Table(d, subdivs, bo), divShort),
        theme: th, bar: null, pct: new Set([3, 5, 7, 8]) })),
      top: [topBlock(d, 'Ret', 'RETURN', label, dt, TH_RTN, RTN_TEXT), topBlock(d, 'Red', 'REDIRECTION', label, dt, TH_RED, REDIR_TEXT)],
    }
  })
  const bottomBlocks = [bottomBlock('Speed Post', tables[T_SPEED].d), bottomBlock('Parcel', tables[T_PARCEL].d)]

  const dp = []
  for (const [label, , , key] of parts) for (const [bo, where, th] of [[true, 'AT BO', TH_BO], [false, 'EX BO', TH_EXBO]])
    dp.push({ title: `D+0 ANALYSIS FOR ${label} ${where} ${dt}`, heads: DP_HEADS, rows: dpRows(d0Table(tables[key].d, subdivs, bo), divShort),
      theme: th, bar: null, pct: new Set([3, 5, 7, 8]) })
  const small = [DP_WIDTHS.reduce((a, b) => a + b) - 3 * 420, 420, 420, 420]
  for (const [key, th] of DP_OTHER) {
    const { h1, h2, req, d } = tables[key]
    const g = sortBy(bySubdiv(d, subdivs, ['A', 'B']).map((r) => ({ ...r, P: pct(r.A, r.B) })), ['P', -1])
    const rows = g.map((r, k) => { const ok = r.P >= req
      return row([r.SubDiv, r.A, r.B, r.P], [...Array(3).fill(ZEBRA[k % 2]), ok ? GOOD_FILL : BAD_FILL], [NAVY, null, null, ok ? GOOD_TEXT : BAD_TEXT]) })
    const ta = g.reduce((s, r) => s + r.A, 0), tb = g.reduce((s, r) => s + r.B, 0), tp = pct(ta, tb)
    rows.push(row([divShort, ta, tb, tp], Array(4).fill(GOLD), [NAVY, NAVY, NAVY, tp >= req ? GOOD_TEXT : BAD_TEXT], true))
    dp.push({ title: key, heads: ['Name of the Sub Division', h1, h2, `Rq ${req}%`], rows, theme: th, bar: null, pct: new Set([3]), widths: small })
  }

  const D0_XW = [26, 11, 13, 15, 14, 16, 13, 15, 13], TOP_XW = [6, 30, 24, 11, 15, 16]
  const out = [
    { id: 'mmu', name: `MMU Report ${day}`, subtitle: `Daily Performance Report  |  ${long}`, blocks: summary,
      widths: [440, 190, 220, 170],
      xlsx: [
        { sheet: 'MMU Report', title: `MMU ${division} - ${long}`, blocks: summary, widths: [30, 11, 13, 10] },
        ...offices.map((o) => ({ sheet: o.sheet, blocks: [o.block], widths: [24, 30, 11, 13, 10], sticky: 2 })),
        ...d0.flatMap((p) => [
          { sheet: `${p.short} D0 Analysis`, blocks: p.d0, widths: D0_XW, gap: 2 },
          { sheet: `${p.short} Top 15 Rtn-Redir`, blocks: p.top, widths: TOP_XW, gap: 2 }]),
      ] },
    { id: 'bottom', name: `Bottom 15 Offices ${day}`, blocks: bottomBlocks, png: false,
      xlsx: [{ sheet: 'Bottom 15', title: `MMU ${division} - Bottom 15 Offices - ${long}`, blocks: bottomBlocks, widths: [6, 28, 22, 10, 13, 9, 9] }] },
    ...bottomBlocks.map((b, i) => ({ id: `bottom${i}`, name: `Bottom 15 ${['Speed Post', 'Parcel'][i]} ${day}`, blocks: [b], screen: false,
      subtitle: `${['Speed Post', 'Parcel'][i]} - Bottom 15 Offices  |  ${long}`, widths: [80, 440, 330, 150, 180, 140, 130],
      foot: '% = (D0 Delivered + Redirected + Returned) / Received x 100' })),
    { id: 'dp', name: `Delivery Performance ${day}`, subtitle: `Delivery Performance  |  ${long}`, blocks: dp, widths: DP_WIDTHS,
      foot: 'Green = target met, Red = target not met  |  BO = Branch Offices, EX BO = all other offices',
      xlsx: [{ sheet: 'Delivery Performance', blocks: dp, widths: [26, 11, 13, 15, 14, 19, 13, 18, 18], gap: 2 }] },
    ...d0.flatMap((p) => [
      { id: `d0${p.short}`, name: `D0 Analysis ${p.short} ${day}`, subtitle: `D+0 Analysis - ${p.short === 'Speed' ? 'Speed Doc' : 'Parcel'}  |  ${long}`,
        blocks: p.d0, widths: [330, 130, 170, 190, 175, 200, 165, 190, 170],
        foot: 'BO = Branch Offices only  |  EX BO = all other offices (HO / SO etc.)  |  D0(D+R+R)% = (Delivered + Redirected + Returned) / Received' },
      { id: `top${p.short}`, name: `Top 15 Return Redirection ${p.short} ${day}`,
        subtitle: `Top 15 Return & Redirection - ${p.short === 'Speed' ? 'Speed Doc' : 'Parcel'}  |  ${long}`,
        blocks: p.top, widths: [80, 360, 290, 140, 200, 210], foot: 'All offices (BO + EX BO)  |  ranked by number of articles' }]),
  ]
  return { division, outputs: out }
}
