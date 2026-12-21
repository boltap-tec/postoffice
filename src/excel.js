// Read .xlsx / .csv files and write .xlsx files, in the browser.
// Libraries are loaded only when needed, so normal pages stay fast.

export const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')

function rowsToObjects(rows) {
  const clean = rows.filter((r) => r.some((c) => c !== null && c !== undefined && String(c).trim() !== ''))
  if (!clean.length) return []
  const headers = clean[0].map((h) => String(h ?? '').trim())
  return clean.slice(1).map((r) => Object.fromEntries(headers.map((h, i) => [h, r[i] ?? null])))
}

// The first sheet as plain rows of cells, for files with title lines above the headings.
export async function readRows(file) {
  if (/\.csv$/i.test(file.name) || file.type === 'text/csv') {
    const Papa = (await import('papaparse')).default
    return Papa.parse(await file.text(), { skipEmptyLines: true }).data
  }
  const { default: readExcelFile } = await import('read-excel-file/browser')
  return (await readExcelFile(file))[0]?.data || []
}

// Returns { sheetName: [ {Header: value, ...}, ... ], ... }
export async function readWorkbook(file) {
  if (/\.csv$/i.test(file.name) || file.type === 'text/csv') {
    const Papa = (await import('papaparse')).default
    const text = await file.text()
    const { data } = Papa.parse(text, { skipEmptyLines: true })
    return { Sheet1: rowsToObjects(data) }
  }
  const { default: readExcelFile } = await import('read-excel-file/browser')
  const sheets = await readExcelFile(file)
  return Object.fromEntries(sheets.map((s) => [s.sheet, rowsToObjects(s.data)]))
}

// Find a value in a row by any of several header spellings (case/space/underscore-insensitive).
export function pick(row, ...names) {
  const want = names.map(norm)
  for (const k of Object.keys(row)) {
    if (want.includes(norm(k))) {
      const v = row[k]
      if (v === null || v === undefined) return ''
      if (v instanceof Date) return v.toISOString().slice(0, 10)
      if (typeof v === 'number' && Number.isInteger(v)) return String(v)
      return String(v).trim()
    }
  }
  return ''
}

export function pickNum(row, ...names) {
  const v = pick(row, ...names).replace(/,/g, '')
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

// Excel dates may arrive as Date, ISO text, dd/mm/yyyy or dd-mm-yyyy.
export function pickDate(row, ...names) {
  const v = pick(row, ...names)
  if (!v) return ''
  if (/^\d{4}-\d{2}-\d{2}/.test(v)) return v.slice(0, 10)
  const m = v.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/)
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
  if (/^\d{5}$/.test(v)) { // Excel serial number
    const d = new Date(Date.UTC(1899, 11, 30) + Number(v) * 86400000)
    return d.toISOString().slice(0, 10)
  }
  return ''
}

// sheets: [{ sheet: 'Name', rows: [[header...], [value...], ...] }]
export async function writeWorkbook(filename, sheets) {
  const { default: writeExcelFile } = await import('write-excel-file/browser')
  const data = sheets.map(({ sheet, rows }) => ({
    sheet,
    data: rows.map((r, i) => r.map((v) => (i === 0 ? { value: String(v), fontWeight: 'bold' } : v ?? null))),
  }))
  await writeExcelFile(data).toFile(filename)
}
