// Half Margin, Interest Posting and Long Book reports as A4 landscape PDFs.
import { fmtDate, fmtNum } from '../utils'

// groups: [{ title, sub, rows: [[...]] }] each on its own page
async function build({ heading, groups, head, foot, widths = {}, right = [], sign }) {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')])
  const doc = new jsPDF({ compress: true, unit: 'mm', format: 'a4', orientation: 'landscape' })
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), M = 8
  groups.forEach((g, i) => {
    if (i) doc.addPage()
    doc.setFont('helvetica', 'bold').setFontSize(13).setTextColor(20).text(heading, W / 2, 12, { align: 'center' })
    doc.setFontSize(10).text(g.title, W / 2, 18, { align: 'center' })
    doc.setFont('helvetica', 'normal').setFontSize(9).text(g.sub, W / 2, 23, { align: 'center' })
    autoTable(doc, {
      startY: 26, margin: { left: M, right: M, bottom: 12, top: 12 }, head: [head], body: g.rows, foot: g.foot ? [g.foot] : undefined, showFoot: 'lastPage', theme: 'grid', rowPageBreak: 'avoid',
      didParseCell: ({ section, column, cell }) => { if (section !== 'body' && right.includes(column.index)) cell.styles.halign = 'right' },
      styles: { fontSize: 7.5, cellPadding: 1.3, textColor: 20, lineColor: 170, lineWidth: 0.1, valign: 'middle' },
      headStyles: { fillColor: [235, 238, 243], textColor: 20, fontStyle: 'bold' }, footStyles: { fillColor: [245, 246, 248], textColor: 20, fontStyle: 'bold' },
      columnStyles: Object.fromEntries(head.map((_, c) => [c, { ...(widths[c] && { cellWidth: widths[c] }), ...(right.includes(c) && { halign: 'right' }) }])),
    })
    let y = doc.lastAutoTable.finalY + 22
    if (y > H - 22) { doc.addPage(); y = 40 }
    doc.setFontSize(9)
    sign.forEach((s, k) => {
      const x = sign.length === 1 ? W - 50 : 50 + (k * (W - 100)) / (sign.length - 1)
      s.forEach((line, n) => doc.setFont('helvetica', n ? 'normal' : 'bold').text(line || '', x, y + n * 4.5, { align: 'center' }))
    })
  })
  const pages = doc.internal.getNumberOfPages()
  for (let p = 1; p <= pages; p++) doc.setPage(p).setFont('helvetica', 'normal').setFontSize(8).setTextColor(110).text(`Page ${p} of ${pages}`, W - M, H - 5, { align: 'right' })
  return doc.output('blob')
}

export const byOffice = (rows) => {
  const m = {}
  for (const r of rows) (m[r.office || ''] ||= []).push(r)
  return Object.entries(m).sort(([a], [b]) => (!a) - (!b) || a.localeCompare(b))
}
const spm = (o) => ['Signature of PM/SPM', o.office_name, o.office_incharge_name]

export function halfMarginPdf({ office, rows, from, to, split }) {
  const sub = `From ${fmtDate(from)} to ${fmtDate(to)}`
  const group = (title, list) => ({
    title, sub,
    rows: list.map((r, i) => [i + 1, fmtDate(r.date), r.account, r.cif, r.name, r.address, r.office || r.facility, fmtNum(r.amount), '', '']),
    foot: ['', '', '', '', '', '', `Total (${list.length})`, fmtNum(list.reduce((s, r) => s + r.amount, 0)), '', ''],
  })
  return build({
    heading: `Half Margin Verification of B.Os under ${office.office_name}`,
    groups: split ? byOffice(rows).map(([o, l]) => group(o || 'Office not identified', l)) : [group('All offices', rows)],
    head: ['Sl', 'Date', 'Account Number', 'CIF ID', 'Name', 'Address', 'Office', 'Withdrawal', 'Verifying Official Remarks', 'Verifying Official Signature'],
    widths: { 0: 9, 1: 18, 2: 25, 3: 20, 4: 36, 6: 34, 7: 22, 8: 28, 9: 28 }, right: [7],
    sign: [spm(office), ['Signature of Verifying Official'], ['Signature of SDI/IP/ASP']],
  })
}

const counts = (l) => `Total ${l.length}  |  Received ${l.filter((r) => r.received).length}  |  Not received ${l.filter((r) => !r.received).length}`

// all: every row before the Received / Not received filter, for true totals.
export function interestPdf({ office, rows, all, fy, status, split }) {
  const cells = (l) => l.map((r, i) => [i + 1, r.account, r.name, r.cif, r.scheme, r.address, r.office, r.received ? 'Received' : 'Not received', fmtDate(r.received), ''])
  return build({
    heading: `Passbooks for Interest Posting ${fy.replace('_', '-')} : ${office.office_name}`,
    groups: split ? byOffice(rows).map(([o, l]) => ({ title: o || 'Office not identified', sub: counts(all.filter((r) => (r.office || '') === o)), rows: cells(l) }))
      : [{ title: `All offices : ${status}`, sub: counts(all), rows: cells(rows) }],
    head: ['Sl', 'Account Number', 'Name', 'CIF ID', 'Scheme', 'Address', 'Office', 'Status', 'Received on', 'Remarks'],
    widths: { 0: 11, 1: 26, 2: 40, 3: 21, 4: 15, 6: 38, 7: 20, 8: 20, 9: 25 }, sign: [spm(office)],
  })
}

export function longBookPdf({ office, rows, all, from, to, status, split }) {
  const cells = (l) => l.map((r, i) => [i + 1, r.type, r.account, r.trans_id, fmtDate(r.date), fmtNum(r.credit), fmtNum(r.debit), r.office || r.facility, r.name, r.cif, r.address, r.received ? fmtDate(r.received) : 'Not received'])
  const range = `Value date ${fmtDate(from)} to ${fmtDate(to)}`
  return build({
    heading: `Long Book Passbook Report : ${office.office_name}`,
    groups: split ? byOffice(rows).map(([o, l]) => ({ title: o || 'Office not identified', sub: `${range}  |  ${counts(all.filter((r) => (r.office || '') === o))}`, rows: cells(l) }))
      : [{ title: `All offices : ${status}`, sub: `${range}  |  ${counts(all)}`, rows: cells(rows) }],
    head: ['Sl', 'Type', 'Account Number', 'Tran ID', 'Value Date', 'Credit', 'Debit', 'Office', 'Name', 'CIF ID', 'Address', 'Received on'],
    widths: { 0: 10, 1: 14, 2: 25, 3: 21, 4: 18, 5: 18, 6: 18, 7: 32, 8: 32, 9: 20, 11: 20 }, right: [5, 6], sign: [spm(office)],
  })
}
