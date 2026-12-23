// Reads the bank files used by an SPM: HFTI (Half Margin), Last Balance and Long Book.
// Handles .xlsx, real .xls, web pages saved as .xls, and .csv.

const clean = (s) => String(s ?? '').toLowerCase().replace(/[\s_\-/.]/g, '')
const text = (v) => { const s = String(v ?? '').replace(/\u00a0/g, ' ').trim(); return /^(nan|none|null)$/i.test(s) ? '' : s }

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const iso = (y, m, d) => {
  y = Number(y); m = Number(m); d = Number(d)
  if (y < 100) y += 2000
  const t = new Date(Date.UTC(y, m - 1, d))
  return t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : ''
}
// dd/mm/yyyy, dd-mm-yy, dd-MMM-yy, yyyy-mm-dd (a time after it is ignored) -> yyyy-mm-dd, or ''.
export function toDate(v) {
  const s = text(v)
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/)
  if (m) return iso(m[1], m[2], m[3])
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})(?!\d)/)
  if (m) return iso(m[3], m[2], m[1])
  m = s.match(/^(\d{1,2})[\s/-]([a-z]{3})[a-z]*[\s/-](\d{4}|\d{2})(?!\d)/i)
  if (m) { const k = MONTHS.indexOf(m[2].toLowerCase()); return k < 0 ? '' : iso(m[3], k + 1, m[1]) }
  return ''
}
// '10,000.00 D' -> 10000; null when there is no number.
export function toAmount(v) {
  const m = text(v).replace(/,/g, '').match(/-?\d+(\.\d+)?|-?\.\d+/)
  return m ? Number(m[0]) : null
}
// Account numbers of 11 digits lost their first 0 in Excel.
export function toAccount(v) {
  const d = text(v).replace(/\.0+$/, '').replace(/\D/g, '')
  return d.length === 11 ? '0' + d : d
}

// First sheet with data -> rows of text cells.
export async function readSheet(file) {
  const XLSX = await import('xlsx')
  const buf = new Uint8Array(await file.arrayBuffer())
  // raw: numbers inside .csv and web-page files stay as text, so leading zeros are kept.
  const book = XLSX.read(buf, { type: 'array', raw: true, cellNF: true })
  let best = []
  for (const name of book.SheetNames) {
    const ws = book.Sheets[name]
    if (!ws?.['!ref']) continue
    const range = XLSX.utils.decode_range(ws['!ref'])
    const rows = []
    for (let r = range.s.r; r <= range.e.r; r++) {
      const row = []
      for (let c = range.s.c; c <= range.e.c; c++) {
        const cell = ws[XLSX.utils.encode_cell({ r, c })]
        if (!cell || cell.v == null || cell.t === 'e') row.push('')
        else if (cell.t === 'n' && cell.z && XLSX.SSF.is_date(cell.z)) {
          const d = XLSX.SSF.parse_date_code(cell.v)
          row.push(d ? iso(d.y, d.m, d.d) : '')
        } else if (cell.t === 'd') row.push(new Date(cell.v).toISOString().slice(0, 10))
        else row.push(text(cell.v))
      }
      if (row.some(Boolean)) rows.push(row)
    }
    if (rows.length > best.length) best = rows
  }
  if (!best.length) throw new Error('The file is empty or cannot be read')
  return best
}

// For each file: the columns we need, their usual headings, and which are a must.
export const FILES = {
  hfti: {
    title: 'HFTI file',
    cols: {
      date: ['date', 'txndate', 'transactiondate', 'trandate', 'dt', 'bookingdate'],
      trans_id: ['transid', 'tranid', 'trans', 'tran', 'transactionid', 'txnid', 'referenceno', 'refno'],
      account: ['accountno', 'accountnumber', 'acno', 'accno', 'acc', 'account', 'acctno', 'accountid', 'acctid'],
      type: ['type', 'debitcredit', 'drcr', 'txntype', 'trantype'],
      remark: ['remark', 'remarks', 'narration', 'description', 'particulars', 'details', 'tranparticular', 'tranparticulars'],
      amount: ['amount', 'amt', 'value', 'txnamount', 'tranamount', 'transactionamount'],
    },
    must: ['date', 'trans_id', 'account', 'amount'],
    // A file without headings always has these eleven columns in this order.
    fixed: { date: 0, trans_id: 3, account: 4, type: 7, remark: 8, amount: 9 },
  },
  balance: {
    title: 'Last Balance report',
    cols: {
      account: ['accountnumber', 'accountno', 'acno', 'acnumber', 'acctno', 'accountid', 'acctid', 'acid'],
      name: ['cust1name', 'cifname', 'customername', 'custname', 'name'],
      cif: ['cust1cifid', 'cifid', 'cifno', 'custcif', 'cif'],
      address: ['address', 'customeraddress', 'custaddress'],
      balance: ['balanceaftertransaction', 'balance', 'bal', 'availbal', 'availablebalance', 'outstanding'],
      last_date: ['dateoflasttransaction', 'lasttxndate', 'lasttransactiondate', 'lastdate'],
      bo_name: ['boname', 'branchofficename', 'branchoffice'],
    },
    must: ['account', 'name'],
  },
  longbook: {
    title: 'Long Book',
    cols: {
      type: ['type', 'trantype'],
      account: ['accountnumber', 'accountno', 'acno', 'acctno', 'accountid', 'acctid'],
      scheme: ['schemecode', 'scheme', 'schmcode'],
      trans_id: ['tranid', 'transid', 'transactionid'],
      date: ['valuedate', 'valdate', 'trandate', 'date'],
      remark: ['tranpart', 'tranparticular', 'tranparticulars', 'particulars', 'narration', 'remarks'],
      credit: ['credit', 'creditamt', 'cr'],
      debit: ['debit', 'debitamt', 'dr'],
    },
    must: ['account', 'trans_id', 'date'],
  },
}

// Finds the heading row (best match within the first 120 rows) and the place of each column.
export function detect(rows, kind) {
  const { cols, fixed } = FILES[kind]
  let best = { header: -1, map: {} }, score = 0
  for (let r = 0; r < Math.min(120, rows.length); r++) {
    const cells = rows[r].map(clean)
    const map = {}
    for (const [k, names] of Object.entries(cols)) {
      for (const n of names) { const i = cells.indexOf(n); if (i >= 0 && !Object.values(map).includes(i)) { map[k] = i; break } }
    }
    const s = Object.keys(map).length
    if (s > score) { score = s; best = { header: r, map } }
  }
  if (score >= 3) {
    // Headings are often typed by hand: a missing one is taken from its usual place when the rest of the layout fits.
    if (fixed && best.map.date === 0 && best.map.amount === fixed.amount) {
      for (const [k, i] of Object.entries(fixed)) if (best.map[k] == null && !Object.values(best.map).includes(i)) best.map[k] = i
    }
    return best
  }
  if (fixed && rows[0].length >= 10 && toDate(rows[0][0])) return { header: -1, map: { ...fixed } }
  return { header: score ? best.header : 0, map: score ? best.map : {} }
}

const reader = (map) => (row, k) => (map[k] == null || map[k] < 0 ? '' : text(row[map[k]]))
const facilityOf = (s) => (String(s).match(/(?:BO|PO|HO|SO)\d{11}/i)?.[0] || '').toUpperCase()

// -> { records: [{key, data}], total, repeated, errors: [text] }
function collect(rows, header, fn) {
  const seen = new Set(), records = [], errors = []
  let total = 0, repeated = 0
  rows.forEach((row, i) => {
    if (i <= header) return
    const out = fn(row)
    if (!out) return
    total++
    if (out.error) { errors.push(`Row ${i + 1}: ${out.error}`); return }
    if (seen.has(out.key)) { repeated++; return }
    seen.add(out.key); records.push(out)
  })
  return { records, total, repeated, errors }
}

export function parseHfti(rows, { header, map }) {
  const get = reader(map)
  const prev = {} // merged cells: the value is only in the first row
  return collect(rows, header, (row) => {
    const amountText = get(row, 'amount')
    const v = {}
    for (const k of ['date', 'trans_id', 'account']) { v[k] = get(row, k) || prev[k] || ''; prev[k] = v[k] }
    if (!amountText && !get(row, 'remark')) return null
    const date = toDate(v.date), account = toAccount(v.account), amount = toAmount(amountText)
    const trans_id = v.trans_id.replace(/\.0$/, '')
    if (!date) return { error: `date "${v.date}" not understood` }
    if (!trans_id) return { error: 'no transaction ID' }
    if (!account) return { error: 'no account number' }
    if (amount == null) return { error: 'no amount' }
    const remark = get(row, 'remark')
    return { key: `${date}|${trans_id}|${account}`, data: { date, trans_id, account, type: get(row, 'type'), remark, amount, facility: facilityOf(remark) } }
  })
}

export function parseBalance(rows, { header, map }) {
  const get = reader(map)
  return collect(rows, header, (row) => {
    const account = toAccount(get(row, 'account'))
    if (account.length < 8) return null // totals and page headings
    return { key: account, data: { a: account, n: get(row, 'name'), c: get(row, 'cif').replace(/\.0$/, ''), d: get(row, 'address').replace(/\s+/g, ' '), b: toAmount(get(row, 'balance')) ?? 0, l: toDate(get(row, 'last_date')), o: get(row, 'bo_name') } }
  })
}

export function parseLongBook(rows, { header, map }) {
  const get = reader(map)
  return collect(rows, header, (row) => {
    const account = toAccount(get(row, 'account'))
    if (account.length < 8) return null
    const date = toDate(get(row, 'date')), trans_id = get(row, 'trans_id')
    if (!date) return { error: `value date "${get(row, 'date')}" not understood` }
    const credit = toAmount(get(row, 'credit')) || 0, debit = toAmount(get(row, 'debit')) || 0
    return { key: `${date}|${trans_id}|${account}|${credit}|${debit}`, data: { date, trans_id, account, type: get(row, 'type'), scheme: get(row, 'scheme'), credit, debit, facility: facilityOf(get(row, 'remark')) } }
  })
}
