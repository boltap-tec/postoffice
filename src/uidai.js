// UIDAI "Kit Date-wise Report" (doptnaadhar.online): reading the file and comparing it with the portal entries.
import { norm } from './excel'
import { datesFromName, sameDivision } from './booking'

const DAY = 86400000
const text = (v) => String(v ?? '').trim()

// Turns the date headings (01-12, 02-12 ...) into full dates using the period in the title or file name.
function headingDates(heads, from, to) {
  const byDay = new Map()
  for (let t = Date.parse(from); t <= Date.parse(to); t += DAY) {
    const iso = new Date(t).toISOString().slice(0, 10)
    byDay.set(`${iso.slice(8, 10)}-${iso.slice(5, 7)}`, iso)
  }
  return heads.map((h, i) => {
    if (h instanceof Date) return { i, date: h.toISOString().slice(0, 10) }
    const m = text(h).match(/^(\d{1,2})[-/.](\d{1,2})(?:[-/.]\d{2,4})?$/)
    return m && { i, label: text(h), date: byDay.get(`${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`) }
  }).filter(Boolean)
}

// rows: the sheet as an array of rows. Returns the counts of one division, ready to be saved.
// Closing dates without a single count are left out: UIDAI has not published them yet.
export function parseUidai(rows, fileName, divisionName) {
  const at = rows.findIndex((r) => r.some((c) => norm(c) === 'stationid'))
  if (at < 0) throw new Error('This is not the UIDAI Kit Date-wise report: no "Station ID" column')
  const heads = rows[at]
  const col = (...names) => heads.findIndex((h) => names.includes(norm(h)))
  const cStation = col('stationid'), cDivision = col('division'), cOffice = col('office'), cTotal = col('total')

  const period = [rows.slice(0, at).flat().map(text).join(' '), fileName.replace(/(\d{2})(\d{2})(\d{4})/g, '$1.$2.$3')]
    .map((s) => {
      const d = [...new Set([...s.matchAll(/(?<!\d)\d{1,2}[._/-]\d{1,2}[._/-]\d{4}(?!\d)/g)].map((m) => datesFromName(m[0].replace(/\//g, '-')).from))].filter(Boolean).sort()
      return d.length && [d[0], d[d.length - 1]]
    }).find(Boolean)
  if (!period) throw new Error('The period (from and to date) is not in the title or the file name')
  const days = headingDates(heads, ...period)
  if (!days.length) throw new Error('No date columns found in the file')
  const odd = days.find((d) => !d.date)
  if (odd) throw new Error(`Column ${odd.label} is outside the period in the title`)

  const all = rows.slice(at + 1).filter((r) => text(r[cStation]))
  const mine = cDivision < 0 ? all : all.filter((r) => sameDivision(text(r[cDivision]), divisionName))
  if (!mine.length) {
    const others = [...new Set(all.map((r) => text(r[cDivision])))].join(', ')
    throw new Error(others ? `This file is for ${others}, not ${divisionName}` : 'The file has no kits')
  }

  const seen = new Set()
  const out = []
  for (const r of mine) {
    const station_id = text(r[cStation]), office_name = cOffice < 0 ? '' : text(r[cOffice])
    if (seen.has(station_id)) throw new Error(`Station ID ${station_id} is in the file twice`)
    seen.add(station_id)
    let sum = 0
    for (const { i, date } of days) {
      const total = Number(text(r[i]).replace(/,/g, '') || 0)
      if (!Number.isInteger(total) || total < 0) throw new Error(`${office_name || station_id}: "${text(r[i])}" is not a count`)
      sum += total
      out.push({ station_id, office_name, count_date: date, total })
    }
    if (cTotal >= 0 && text(r[cTotal]) && Number(text(r[cTotal]).replace(/,/g, '')) !== sum) {
      throw new Error(`${office_name || station_id}: the dates add up to ${sum} but the Total column says ${text(r[cTotal])}`)
    }
  }
  const dates = days.map((d) => d.date).sort()
  const last = out.reduce((a, c) => (c.total && c.count_date > a ? c.count_date : a), '')
  if (!last) throw new Error('All counts in the file are 0')
  const counts = out.filter((c) => c.count_date <= last)
  return {
    counts, kits: mine.length, from: dates[0], to: last,
    skipped: dates.filter((d) => d > last), total: counts.reduce((a, c) => a + c.total, 0),
  }
}

// Kit by kit and date by date, for the dates UIDAI data was uploaded for.
// Portal entries of other dates are not counted, otherwise they would look like differences.
export function compareUidai(stations, entries, counts) {
  const dates = [...new Set(counts.map((c) => c.count_date))].sort()
  const known = new Set(dates)
  const kits = new Map()
  const idOf = new Map()
  for (const s of stations) {
    idOf.set(s.id, s.station_id)
    if (!kits.has(s.station_id)) kits.set(s.station_id, { station_id: s.station_id, office_name: s.office_name, sub_division: s.sub_division, active: s.active, inPortal: true, inUidai: false, u: {}, p: {} })
  }
  for (const c of counts) {
    if (!kits.has(c.station_id)) kits.set(c.station_id, { station_id: c.station_id, office_name: c.office_name, sub_division: '', inPortal: false, u: {}, p: {} })
    const k = kits.get(c.station_id)
    k.inUidai = true
    k.u[c.count_date] = c.total
  }
  for (const e of entries) {
    const k = kits.get(idOf.get(e.station_ref))
    if (k && known.has(e.entry_date)) k.p[e.entry_date] = (k.p[e.entry_date] || 0) + e.total
  }
  const rows = []
  for (const k of kits.values()) {
    const days = dates.map((date) => {
      const uidai = k.u[date] || 0, portal = k.p[date] || 0
      return { date, uidai, portal, diff: portal - uidai, entered: date in k.p }
    })
    if (!k.inUidai && !k.active && !days.some((d) => d.entered)) continue
    const sum = (f) => days.reduce((a, d) => a + d[f], 0)
    const row = { ...k, days, uidai: sum('uidai'), portal: sum('portal'), wrong: days.filter((d) => d.diff) }
    row.diff = row.portal - row.uidai
    rows.push(row)
  }
  rows.sort((a, b) => a.sub_division.localeCompare(b.sub_division) || a.office_name.localeCompare(b.office_name) || a.station_id.localeCompare(b.station_id))
  const byDate = dates.map((date, i) => {
    const list = rows.map((r) => r.days[i])
    const uidai = list.reduce((a, d) => a + d.uidai, 0), portal = list.reduce((a, d) => a + d.portal, 0)
    return { date, uidai, portal, diff: portal - uidai, wrong: list.filter((d) => d.diff).length }
  })
  return { dates, rows, byDate }
}

// The result in words, for one kit over the period.
export function verdict(r) {
  if (!r.inPortal) return { text: 'Kit not in portal', tone: 'bad' }
  if (!r.inUidai) return { text: 'Not in UIDAI data', tone: 'warn' }
  if (!r.wrong.length) return { text: 'Matched', tone: 'ok' }
  if (!r.diff) return { text: 'Total same, dates differ', tone: 'warn' }
  return { text: r.diff < 0 ? 'Less in portal' : 'More in portal', tone: 'bad' }
}

export const dayVerdict = (d) => (!d.diff ? 'Matched' : !d.entered ? 'Not entered in portal' : d.diff < 0 ? 'Less in portal' : 'More in portal')
export const signed = (v) => (v > 0 ? `+${v}` : String(v))
