// Today's date in India (YYYY-MM-DD), independent of the phone's timezone.
export function todayIST(offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * 86400000)
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d)
}

export function fmtDate(iso) {
  if (!iso) return ''
  const [y, m, d] = iso.slice(0, 10).split('-')
  return `${d}-${m}-${y}`
}

export function fmtTime(ts) {
  if (!ts) return ''
  return new Date(ts).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
}

export function slugify(s) {
  return String(s).toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
}

// Supabase returns max 1000 rows per request; this pages through everything.
export async function fetchAll(makeQuery, pageSize = 1000) {
  let from = 0
  const out = []
  for (;;) {
    const { data, error } = await makeQuery().range(from, from + pageSize - 1)
    if (error) throw error
    out.push(...data)
    if (data.length < pageSize) return out
    from += pageSize
  }
}

export function downloadCSV(filename, rows) {
  if (!rows.length) return
  const headers = Object.keys(rows[0])
  const esc = (v) => {
    const s = v == null ? '' : String(v)
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const csv = [headers.join(','), ...rows.map((r) => headers.map((h) => esc(r[h])).join(','))].join('\n')
  const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    window.prompt('Copy this:', text)
    return false
  }
}

export function divisionLink(slug) {
  return `${window.location.origin}/d/${slug}`
}

export function officeLabel(o) {
  return `${o.office_name}${o.station_id ? ` · ${o.station_id}` : ''}`
}

export function errMsg(e) {
  return e?.message || String(e)
}

export function fmtNum(n, digits = 2) {
  const v = Number(n || 0)
  return v.toLocaleString('en-IN', { minimumFractionDigits: digits, maximumFractionDigits: digits })
}

// Indian financial year label for a YYYY-MM-DD date, e.g. 2026_2027
export function finYear(iso) {
  const [y, m] = iso.split('-').map(Number)
  return m >= 4 ? `${y}_${y + 1}` : `${y - 1}_${y}`
}

export function finYearStart(iso = todayIST()) {
  const [y] = finYear(iso).split('_')
  return `${y}-04-01`
}
