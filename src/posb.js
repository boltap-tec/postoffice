// POSB: reading the Product Wise A/C Report and working out the reports.
import { readRows, norm } from './excel'
import { fetchAll, fmtDate, finYear, finYearStart } from './utils'
import { supabase } from './supabase'
import { addDays, monthOf } from './booking'

export const FULL = { opened: 'Accounts opened', closed: 'Accounts closed' }

// Finacle scheme code -> name used in the reports. Codes not listed are shown as they are.
const SCHEMES = {
  RD: 'RD', TD: 'TD', SBSGP: 'SB General', SBBAS: 'SB Basic', SSA: 'SSA', PPFGP: 'PPF', MIS: 'MIS', SCSS: 'SCSS',
  KVN: 'KVP', KVP: 'KVP (old)', NSC8: 'NSC VIII', NSC9: 'NSC IX', MSSC: 'Mahila Samman', NSS87: 'NSS 87', NSS92: 'NSS 92',
}
export const schemeName = (c) => SCHEMES[c] || c

const TYPE = { HPO: 'HO', SPO: 'SO', BPO: 'BO' }
export const typeOf = (o) => TYPE[o.office_type] || ''

/* ---------- reading the file ---------- */

// Rows of one file. The Total line is ignored: Finacle prints a wrong figure there, so the rows are added up here.
export async function readPosbFile(file) {
  const grid = await readRows(file)
  const at = grid.findIndex((r) => r.some((c) => /^solid/.test(norm(c))))
  if (at < 0) throw new Error('Not a Product Wise A/C Report: the column "SOL ID / BOCODE" was not found')
  const head = grid[at].map((h) => String(h ?? '').trim())
  const code = head.findIndex((h) => /^solid/.test(norm(h)))
  const name = head.findIndex((h) => norm(h) === 'name')
  const so = head.findIndex((h) => norm(h) === 'soname')
  if (name < 0 || so < 0) throw new Error('The columns "Name" and "SO Name" are needed')
  const cols = head.map((h, i) => [h.toUpperCase(), i]).filter(([h, i]) => h && ![code, name, so].includes(i))
  if (!cols.length) throw new Error('The file has no scheme columns')
  const rows = []
  const seen = new Set()
  for (const [i, r] of grid.slice(at + 1).entries()) {
    const id = String(r[code] ?? '').trim().toUpperCase()
    const office = String(r[name] ?? '').trim()
    if (!id) {
      if (office && !/^total/i.test(office)) throw new Error(`Row ${at + i + 2}: ${office} has no SOL ID / BO code`)
      continue
    }
    if (seen.has(id)) throw new Error(`${id} (${office}) is in the file twice`)
    seen.add(id)
    const counts = {}
    for (const [h, c] of cols) {
      const t = String(r[c] ?? '').replace(/,/g, '').trim()
      if (t && !/^\d+(\.0+)?$/.test(t)) throw new Error(`Row ${at + i + 2}: ${h} of ${office} is not a number`)
      if (Number(t)) counts[h] = (counts[h] || 0) + Number(t)
    }
    rows.push({ code: id, name: office, so_name: String(r[so] ?? '').trim(), counts })
  }
  if (!rows.length) throw new Error('The file has no offices')
  return { rows, accounts: rows.reduce((a, r) => a + total(r.counts), 0) }
}

export const total = (counts, scheme) => (scheme ? counts?.[scheme] || 0 : Object.values(counts || {}).reduce((a, v) => a + v, 0))

/* ---------- Finacle office -> office of Office Details ---------- */

const plain = (s) => {
  const t = String(s || '').toLowerCase().replace(/\(.*?\)/g, '').replace(/\b[bsh]\.?\s?o\b\.?/g, '').replace(/\bmdg\b/, '').trim()
  return t.replace(/(.)\s+ariyalur$/, '$1').replace(/[^a-z]/g, '')
}
function distance(a, b) {
  let prev = [...Array(b.length + 1).keys()]
  for (let i = 1; i <= a.length; i++) {
    const row = [i]
    for (let j = 1; j <= b.length; j++) row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    prev = row
  }
  return prev[b.length]
}

// Bank offices not linked yet, each with the office it most likely is. sure = same name; otherwise the user should look.
export function suggestLinks(rows, offices) {
  const known = new Set(offices.map((o) => o.bo_code).filter(Boolean))
  const free = offices.filter((o) => typeOf(o) && !o.bo_code)
  const todo = [...new Map(rows.filter((r) => !known.has(r.code)).map((r) => [r.code, r])).values()]
  const taken = new Set()
  const pool = (r) => free.filter((o) => !taken.has(o.id) && (typeOf(o) === 'BO') === !!r.so_name)
  const out = new Map()
  const take = (r, o, sure) => { taken.add(o.id); out.set(r.code, { ...r, office: o.id, sure }) }
  for (const r of todo) {
    let hit = pool(r).filter((o) => plain(o.office_name) === plain(r.name) || (o.finacle_name && norm(o.finacle_name) === norm(r.name)))
    if (hit.length > 1) hit = hit.filter((o) => plain(o.sub_office_name) === plain(r.so_name))
    if (hit.length === 1) take(r, hit[0], true)
  }
  for (const r of todo) {
    if (out.has(r.code)) continue
    const near = pool(r).filter((o) => !r.so_name || plain(o.sub_office_name) === plain(r.so_name))
      .map((o) => [distance(plain(o.office_name), plain(r.name)), o]).filter(([d]) => d <= 3).sort((a, b) => a[0] - b[0])
    if (near.length && near[0][0] < (near[1]?.[0] ?? 99)) take(r, near[0][1], false)
    else out.set(r.code, { ...r, office: '', sure: false })
  }
  return [...out.values()]
}

/* ---------- any period out of the uploaded files ---------- */

// Each file runs from its first day to the day after its last day. A period is a way from its start to its end:
// a file passed forwards is added, one passed backwards is subtracted. Returns [[upload, +1 | -1], …], or null when the files do not reach.
export function pathOf(uploads, kind, from, to) {
  const goal = addDays(to, 1)
  if (from === goal) return []
  const back = new Map([[from, null]])
  const queue = [from]
  while (queue.length) {
    const day = queue.shift()
    for (const u of uploads) {
      if (u.kind !== kind) continue
      const end = addDays(u.to_date, 1)
      const next = u.from_date === day ? [end, 1] : end === day ? [u.from_date, -1] : null
      if (!next || back.has(next[0])) continue
      back.set(next[0], [day, u, next[1]])
      if (next[0] === goal) {
        const out = []
        for (let at = goal; back.get(at); at = back.get(at)[0]) out.push(back.get(at).slice(1))
        return out
      }
      queue.push(next[0])
    }
  }
  return null
}

// The three periods of the daily report for an "as on" date.
export function periodsOf(asOn) {
  const fy = finYearStart(asOn)
  const month = monthOf(asOn)[0]
  return { year: [fy, asOn], before: [fy, addDays(month, -1)], month: [month, asOn] }
}
const both = (uploads, [f, t]) => ['opened', 'closed'].map((k) => pathOf(uploads, k, f, t))
const reaches = (uploads, p) => both(uploads, p).every(Boolean)

// Dates on which the year or the month can be reported, latest first.
export function reportDates(uploads) {
  const ends = new Set(uploads.flatMap((u) => [u.to_date, addDays(u.from_date, -1)]))
  return [...ends].filter((d) => { const p = periodsOf(d); return reaches(uploads, p.year) || reaches(uploads, p.month) }).sort().reverse()
}

// All From / To dates that can be reported, as [from, to]. Files that touch each other, directly or through
// other files, form a group; any two days of a group can be reported. Both kinds must have them in one group.
export function reachable(uploads) {
  const group = (kind) => {
    const up = new Map()
    const root = (d) => { while (up.get(d) !== d) d = up.get(d); return d }
    for (const u of uploads) {
      if (u.kind !== kind) continue
      const ends = [u.from_date, addDays(u.to_date, 1)]
      for (const d of ends) if (!up.has(d)) up.set(d, d)
      up.set(root(ends[0]), root(ends[1]))
    }
    return new Map([...up.keys()].map((d) => [d, root(d)]))
  }
  const o = group('opened'), c = group('closed')
  const days = [...o.keys()].filter((d) => c.has(d)).sort()
  return days.flatMap((a, i) => days.slice(i + 1).filter((b) => o.get(a) === o.get(b) && c.get(a) === c.get(b)).map((b) => [a, addDays(b, -1)]))
}

// Whole year from 1 April, or whole month from the 1st: the targets that a period can be compared with.
export const targetBasis = (from, to) => (from === finYearStart(to) ? 'year' : from === monthOf(to)[0] ? 'month' : null)

export const loadUploads = (divisionId) => fetchAll(() => supabase.from('posb_uploads').select('*').eq('division_id', divisionId).order('from_date').order('to_date').order('kind'))
export const loadOffices = (divisionId) => fetchAll(() => supabase.from('offices')
  .select('id, office_id, office_name, office_type, sub_office_name, sub_division, active, bo_code, finacle_name').eq('division_id', divisionId).order('sub_division').order('office_name').order('id'))

export async function loadRows(uploads, p) {
  const ids = [...new Set(Object.values(p).flatMap((x) => both(uploads, x)).filter(Boolean).flat().map(([u]) => u.id))]
  const parts = []
  for (let i = 0; i < ids.length; i += 50) {
    parts.push(await fetchAll(() => supabase.from('posb_rows').select('upload_id, code, name, so_name, counts').in('upload_id', ids.slice(i, i + 50)).order('upload_id').order('code')))
  }
  return parts.flat()
}

/* ---------- report ---------- */

const zero = () => ({ opened: {}, closed: {} })

// One line per office with the scheme-wise counts of each period. A period the files do not reach is null.
// periods: { name: [from, to] }
export function officeLines(offices, uploads, rows, periods) {
  const EMPTY = Object.fromEntries(Object.keys(periods).map((k) => [k, null]))
  const byUpload = new Map()
  for (const r of rows) { if (!byUpload.has(r.upload_id)) byUpload.set(r.upload_id, []); byUpload.get(r.upload_id).push(r) }
  const lines = offices.filter((o) => typeOf(o) && (o.active || o.bo_code)).map((o) => ({
    id: o.id, code: o.bo_code, name: o.office_name, type: typeOf(o), sub: o.sub_division || 'Other', so: o.sub_office_name, linked: true, ...EMPTY,
  }))
  const byCode = new Map(lines.filter((l) => l.code).map((l) => [l.code, l]))
  const subOfSo = new Map(offices.filter((o) => o.finacle_name).map((o) => [norm(o.finacle_name), o.sub_division]))
  for (const r of rows) if (!byCode.has(r.code)) {
    const l = { id: r.code, code: r.code, name: r.name, type: r.so_name ? 'BO' : 'SO', sub: subOfSo.get(norm(r.so_name)) || 'Not in Office Details', so: r.so_name, linked: false, ...EMPTY }
    byCode.set(r.code, l); lines.push(l)
  }
  for (const [p, span] of Object.entries(periods)) {
    const [opened, closed] = both(uploads, span)
    if (!opened || !closed) continue
    for (const l of lines) l[p] = zero()
    for (const [kind, path] of [['opened', opened], ['closed', closed]]) {
      for (const [u, sign] of path) for (const r of byUpload.get(u.id) || []) {
        const c = byCode.get(r.code)[p][kind]
        for (const [s, n] of Object.entries(r.counts)) c[s] = (c[s] || 0) + sign * n
      }
    }
  }
  return lines
}

export const opened = (l, p, s) => (l[p] ? total(l[p].opened, s) : null)
export const closed = (l, p, s) => (l[p] ? total(l[p].closed, s) : null)
export const net = (l, p, s) => (l[p] ? opened(l, p, s) - closed(l, p, s) : null)
// Adds up a column; null (not known) when any line is not known.
export const sum = (list, fn) => { let t = 0; for (const x of list) { const v = fn(x); if (v == null) return null; t += v } return t }
export const pct = (done, target) => (target > 0 && done != null ? (done / target) * 100 : null)

// Targets of each office: { id: { year, month } }. A month without its own target gets one twelfth of the year.
export function targetsOf(list, asOn) {
  const m = Number(asOn.slice(5, 7))
  const out = {}
  for (const t of list) { const o = (out[t.office_ref] ??= {}); if (t.month === 0) o.year = t.target; else if (t.month === m) o.month = t.target }
  for (const o of Object.values(out)) o.month ??= o.year == null ? undefined : Math.round(o.year / 12)
  return out
}

export const shortSub = (s) => s.replace(/\s*sub[\s-]*(division|dn)\s*$/i, '').trim() || s
export const subsOf = (lines) => [...new Set(lines.map((l) => l.sub))].sort((a, b) => a.localeCompare(b))
export const schemesOf = (lines) => {
  const t = {}
  for (const l of lines) for (const p of ['year', 'month', 'range']) for (const k of ['opened', 'closed']) for (const [s, n] of Object.entries(l[p]?.[k] || {})) if (n) t[s] = Math.max(t[s] || 0, 1) + Math.abs(n)
  return Object.keys(t).sort((a, b) => t[b] - t[a])
}

const dot = (iso) => fmtDate(iso).replace(/-/g, '.')
const short = (iso) => `${dot(iso).slice(0, 6)}${iso.slice(2, 4)}`
const monthName = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const pctCell = (v) => (v == null ? null : { pct: v })
const rank = { HO: 0, SO: 1, BO: 2 }
const byType = (a, b) => rank[a.type] - rank[b.type] || a.name.localeCompare(b.name)

// The sheets of the master report. { key, name, title, cols, rows, total, note }. '#' in a heading = number column.
export function masterSheets(lines, targets, asOn, { limit = 10, basis = 'month' } = {}) {
  const p = periodsOf(asOn)
  const fy = `FY ${finYear(asOn).replace('_', '-').replace(/-\d\d(\d\d)$/, '-$1')}`
  const mon = monthName(asOn)
  const april = asOn.slice(5, 7) === '04'
  const upto = april ? '#Net addition before April (nil)' : `#Net addition from ${monthName(p.year[0])} to ${monthName(p.before[1])}`
  const span = `${dot(p.month[0])} to ${dot(asOn)}`
  const goal = (list, k) => { const t = list.map((l) => targets[l.id]?.[k]).filter((v) => v != null); return t.length ? t.reduce((a, v) => a + v, 0) : null }
  const figures = (list) => {
    const n = (k) => sum(list, (l) => net(l, k))
    return { ty: goal(list, 'year'), before: n('before'), tm: goal(list, 'month'), month: n('month'), year: n('year') }
  }
  const division = (list) => { const f = figures(list); return [f.ty, f.before, f.tm, f.month, pctCell(pct(f.month, f.tm)), f.year, pctCell(pct(f.year, f.ty))] }
  const office = (list) => { const f = figures(list); return [f.ty, f.before, f.tm, f.month, f.month, pctCell(pct(f.month, f.tm)), f.year, pctCell(pct(f.year, f.ty))] }
  const head = `Daily Report-POSB Performance as on ${dot(asOn)}`
  const subs = subsOf(lines)

  const sheets = [{
    key: 'division', name: 'division', title: head, label: 'Division',
    cols: ['Sl.No', 'Sub Division', `#POSB Net addition of accounts target- ${fy}`, upto, `#Monthly target- ${mon}`, `#Net addition from ${span}`,
      `#% Achievement for ${mon} upto ${short(asOn)}`, `#Total Net addition upto ${dot(asOn)}`, `#% Achievement for ${fy}`],
    rows: subs.map((s, i) => [i + 1, shortSub(s), ...division(lines.filter((l) => l.sub === s))]),
    total: ['', 'Total', ...division(lines)],
  }]
  for (const s of subs) {
    const list = lines.filter((l) => l.sub === s).sort(byType)
    sheets.push({
      key: `sub:${s}`, name: shortSub(s).toUpperCase().replace(/^JC PURAM$/, 'JCPURAM'), title: head, label: shortSub(s),
      cols: ['Sl.No', 'OFFICE NAME', 'HO/SO/BO', `#POSB Net addition of accounts target- ${fy}`, upto, `#Monthly target- ${mon}`, `#Net addition from ${span}`,
        `#Net addition for ${mon}`, `#% Achievement for ${mon}`, `#Total Net addition as on ${dot(asOn)}`, `#% Achievement for ${fy}`],
      rows: list.map((l, i) => [i + 1, l.name, l.type, ...office([l])]),
      total: ['', 'Total', '', ...office(list)],
    })
  }
  const order = (a, b) => a.sub.localeCompare(b.sub) || byType(a, b)
  for (const [code, name] of [['PPFGP', 'PPF'], ['SSA', 'SSA'], ['SCSS', 'SCSS']]) {
    const has = (l) => ['year', 'month'].some((k) => l[k] && (l[k].opened[code] || l[k].closed[code]))
    const withBo = lines.some((l) => l.type === 'BO' && has(l))
    const list = lines.filter((l) => l.type !== 'BO' || withBo).sort(order)
    const cells = (x) => ['before', 'month'].flatMap((k) => [opened, closed, net].map((fn) => sum(x, (l) => fn(l, k, code)))).concat(sum(x, (l) => net(l, 'year', code)))
    const a = april ? 'before April' : `${short(p.before[0])}-${short(p.before[1])}`
    const b = `${short(p.month[0])}-${short(asOn)}`
    sheets.push({
      key: name, name, title: `Daily Report-${name} Performance as on ${dot(asOn)}`, label: name,
      cols: ['Sl.No', 'OFFICE NAME', 'Sub division name', `#${name} OPENED ${a}`, `#${name} CLOSED ${a}`, april ? '#NET ADDITION BEFORE APRIL' : `#NET ADDITION UPTO ${short(p.before[1])}`,
        `#${name} OPENED ${b}`, `#${name} CLOSED ${b}`, `#Net addition ${b.replace('-', ' to ')}`, `#Total Net addition as on ${dot(asOn)}`],
      rows: list.map((l, i) => [i + 1, l.name, shortSub(l.sub), ...cells([l])]),
      total: ['', 'Total', '', ...cells(list)],
      note: withBo ? '' : `No B.O has ${name} accounts in these dates, so only H.O and S.Os are listed.`,
    })
  }
  const bos = lines.filter((l) => l.type === 'BO')
  const known = bos.every((l) => l[basis])
  const low = known ? bos.filter((l) => opened(l, basis) < limit).sort((a, b) => a.sub.localeCompare(b.sub) || opened(a, basis) - opened(b, basis) || a.name.localeCompare(b.name)) : []
  sheets.push({
    key: 'below', name: `Below ${limit} accounts`, title: `Daily Report-Bos opened below ${limit} accounts`, label: `Below ${limit} accounts`,
    cols: ['Sl.No', 'OFFICE NAME', 'Sub division name', `#opened ${short(p[basis][0])} to ${short(asOn)}`, '#to be opened'],
    rows: low.map((l, i) => [i + 1, l.name, shortSub(l.sub), opened(l, basis), limit - opened(l, basis)]),
    note: known ? `${low.length} of ${bos.length} B.Os opened below ${limit} accounts.` : 'The uploaded files do not give the figures for these dates.', known,
  })
  return sheets
}

// Excel file in the layout of the POSB MASTER sheet.
export async function writeMaster(filename, sheets) {
  const { default: writeExcelFile } = await import('write-excel-file/browser')
  const line = { borderStyle: 'thin', borderColor: '#000000', alignVertical: 'center' }
  const cell = (v, extra) => {
    const base = { ...line, ...extra }
    if (v && typeof v === 'object') return { ...base, type: Number, value: v.pct / 100, format: '0.0%', align: 'center' }
    if (typeof v === 'number') return { ...base, type: Number, value: v, align: 'center' }
    return { ...base, type: String, value: v == null ? '' : v }
  }
  await writeExcelFile(sheets.map((s) => ({
    sheet: s.name.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31),
    stickyRowsCount: 2,
    orientation: 'landscape',
    columns: s.cols.map((c, i) => ({ width: i === 0 ? 7 : c.startsWith('#') ? 17 : i === 1 ? 32 : 18 })),
    data: [
      [{ ...line, type: String, value: s.title, columnSpan: s.cols.length, fontWeight: 'bold', fontSize: 14, align: 'center', height: 26 }, ...Array(s.cols.length - 1).fill(null)],
      s.cols.map((c) => ({ ...line, type: String, value: c.replace(/^#/, ''), fontWeight: 'bold', wrap: true, align: 'center', backgroundColor: '#DCE6F4', height: 78 })),
      ...s.rows.map((r) => r.map((v) => cell(v))),
      ...(s.total ? [s.total.map((v) => cell(v, { fontWeight: 'bold', backgroundColor: '#FFF2CC' }))] : []),
    ],
  }))).toFile(filename)
}
