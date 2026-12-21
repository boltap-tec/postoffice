// UIDAI kit reports (doptnaadhar.online): reading the file and comparing it with the portal entries.
import { norm } from './excel'
import { sameDivision } from './booking'
import { fmtDate, todayIST } from './utils'

const DAY = 86400000
const text = (v) => String(v ?? '').trim()

const isoDate = (y, m, d) => {
  const iso = `${y.length === 2 ? `20${y}` : y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`
  const t = Date.parse(`${iso}T00:00:00Z`)
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === iso ? iso : ''
}

// The dates a title or file name speaks of: "01.12.2026 to 17.12.2026", "20261101_20261218", or one single date.
function periodIn(s) {
  const t = s
    .replace(/(?<!\d)(20\d{2})(\d{2})(\d{2})(?!\d)/g, (m, y, mo, d) => isoDate(y, mo, d) || m)
    .replace(/(?<!\d)(\d{2})(\d{2})(20\d{2})(?!\d)/g, (m, d, mo, y) => isoDate(y, mo, d) || m)
    .replace(/(?<!\d)(\d{1,2})[._/-](\d{1,2})[._/-](\d{4})(?!\d)/g, (m, d, mo, y) => isoDate(y, mo, d) || m)
  const range = t.match(/(20\d{2}-\d{2}-\d{2})[\s_]*(?:to|till|[-–—_])*[\s_]*(20\d{2}-\d{2}-\d{2})/i)
  if (range) return [range[1], range[2]].sort()
  const one = t.match(/20\d{2}-\d{2}-\d{2}/)
  return one && [one[0], one[0]]
}

// Turns the date headings (01-12, 02-12 ...) into full dates. The year comes from the heading itself, else from the
// period in the title or file name, else it is the latest one that is not in the future.
function headingDates(heads, period) {
  const byDay = new Map()
  if (period) {
    for (let t = Date.parse(period[0]); t <= Date.parse(period[1]); t += DAY) {
      const iso = new Date(t).toISOString().slice(0, 10)
      byDay.set(iso.slice(5), iso)
    }
  }
  const today = todayIST()
  return heads.map((h, i) => {
    if (h instanceof Date) return { i, label: fmtDate(h.toISOString()), date: h.toISOString().slice(0, 10) }
    const m = text(h).match(/^(\d{1,2})[-/.](\d{1,2})(?:[-/.](\d{4}|\d{2}))?$/)
    if (!m) return null
    const on = (y) => isoDate(String(y), m[2], m[1])
    const year = Number(today.slice(0, 4))
    const date = m[3] ? on(m[3]) : period ? byDay.get(`${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`) : [on(year), on(year - 1)].find((d) => d && d <= today)
    return { i, label: text(h), date }
  }).filter(Boolean)
}

// rows: the sheet as an array of rows. Returns the counts of one division, ready to be saved.
// Two kinds of file: with a column per date, and without dates (one total per kit). The second kind comes back
// as `undated` and belongs to `pickedDate`, which the user selects; `counts` stays empty until then.
// Closing dates without a single count are left out: UIDAI has not published them yet.
export function parseUidai(rows, fileName, divisionName, pickedDate) {
  const at = rows.findIndex((r) => r.some((c) => norm(c) === 'stationid'))
  if (at < 0) throw new Error('This is not a UIDAI kit report: no "Station ID" column')
  const title = rows.slice(0, at).flat().map(text).join(' ')
  if (/not uidai figures/i.test(title)) throw new Error('This file has the figures entered by the divisions, not the UIDAI figures (see its title). Download the UIDAI kit report instead.')
  const heads = rows[at]
  const col = (...names) => heads.findIndex((h) => names.includes(norm(h)))
  const cStation = col('stationid'), cDivision = col('division'), cOffice = col('office', 'officename')
  let cTotal = col('total', 'totalcount', 'grandtotal')

  const periods = [periodIn(title), periodIn(fileName)].filter(Boolean)
  const period = periods.find(([a, b]) => a !== b) || periods[0]
  let days = headingDates(heads, period)
  const undated = !days.length
  let date = ''
  if (undated) {
    if (period && period[0] !== period[1]) {
      throw new Error(`This file has only one total per kit for ${fmtDate(period[0])} to ${fmtDate(period[1])}. Download the Kit Date-wise report for that period, or this report for one day.`)
    }
    if (cTotal < 0) cTotal = heads.findIndex((h) => /total|count/.test(norm(h)))
    if (cTotal < 0) throw new Error('The file has no date columns and no Total column')
    date = pickedDate ?? (period ? period[0] : '')
    days = [{ i: cTotal, date }]
    cTotal = -1
  }
  const odd = days.find((d) => !d.date)
  if (!undated && odd) throw new Error(period ? `Column ${odd.label} is outside the period in the title` : `Column ${odd.label} is not a date`)
  if (new Set(days.map((d) => d.date)).size < days.length) throw new Error('The same date is in the file twice')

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
  if (!out.some((c) => c.total)) throw new Error('All counts in the file are 0')
  if (undated && !date) return { undated, date, counts: [], kits: mine.length, total: out.reduce((a, c) => a + c.total, 0), skipped: [] }
  if (last > todayIST()) throw new Error('The file has counts for a date in the future')
  const counts = out.filter((c) => c.count_date <= last)
  return {
    undated, date, counts, kits: mine.length, from: dates[0], to: last,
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
