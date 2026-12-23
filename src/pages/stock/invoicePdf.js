// Supply invoices as an A4 PDF, 1 to 4 invoices on a page (stacked, with a cut line between them).
import { fmtDate, fmtNum } from '../../utils'

const FONT = { 1: 11, 2: 9, 3: 7.5, 4: 6.5 }
const GAP = 4 // mm between invoices, with the cut line in it

export async function invoicesPdf({ invoices, items, division, perPage = 1 }) {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')])
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight()
  const M = 10, slotH = (H - 2 * M) / perPage
  const fs = FONT[perPage] || 9
  // Invoices follow one another; a new page starts after `perPage` of them, or when the next one
  // would not fit in what is left of the page. Each starts at least at its equal share of the page.
  // Exact height of an invoice: draw it once on a scratch page.
  const height = (inv) => {
    const t = new jsPDF({ unit: 'mm', format: [W, 2000] })
    return drawInvoice(t, autoTable, inv, items, division, M, 0, W - 2 * M, fs)
  }
  let onPage = 0, y = M
  invoices.forEach((inv, n) => {
    const need = Math.min(height(inv), H - 2 * M)
    if (n > 0) {
      const top = Math.max(y + GAP, M + onPage * slotH)
      if (onPage >= perPage || top + need > H - M) { doc.addPage(); onPage = 0; y = M }
      else {
        y = top
        doc.setLineDashPattern([1.5, 1.5], 0); doc.setDrawColor(120); doc.setLineWidth(0.2)
        doc.line(M, y - 2, W - M, y - 2)
        doc.setLineDashPattern([], 0); doc.setDrawColor(0)
      }
    }
    const startPage = doc.internal.getNumberOfPages()
    y = drawInvoice(doc, autoTable, inv, items, division, M, y, W - 2 * M, fs)
    onPage = doc.internal.getNumberOfPages() > startPage ? perPage : onPage + 1 // ran onto a new page: next one starts fresh
  })
  return doc.output('blob')
}

function drawInvoice(doc, autoTable, inv, items, division, x, y, w, fs) {
  const o = inv.office || {}
  const small = fs <= 8 // 3 or 4 on a page: tighter lines, instructions on one line per item
  const lh = fs * (small ? 0.4 : 0.42) // line height in mm
  const k = small ? 1.12 : 1.25
  doc.setTextColor(0)
  doc.setFont('helvetica', 'bold'); doc.setFontSize(fs + (small ? 2 : 3))
  doc.text(`STOCK BRANCH – ${String(division?.name || '').toUpperCase()}`, x + w / 2, y + lh + 1, { align: 'center' })
  doc.setFontSize(fs + 1)
  doc.text('S U P P L Y   I N V O I C E', x + w / 2, y + 2 * lh + (small ? 1.8 : 2.5), { align: 'center' })
  let cy = y + 2 * lh + (small ? 3 : 4.5)
  doc.setLineWidth(0.5); doc.line(x, cy, x + w, cy); doc.setLineWidth(0.2)
  cy += lh + (small ? 1 : 2)

  doc.setFontSize(fs)
  const left = [['To,', false], [`The ${o.office_incharge_designation || 'Office In-charge'}`, true], [o.office_name, true]]
  const addr = small ? [o.office_address, o.office_pincode && `PIN – ${o.office_pincode}`].filter(Boolean).join(', ') : o.office_address
  if (addr) left.push(...doc.splitTextToSize(addr, w * 0.6).map((s) => [s, false]))
  if (!small && o.office_pincode) left.push([`PIN – ${o.office_pincode}`, false])
  if (o.sub_office_name && o.sub_office_name !== o.office_name) left.push([`(A/c office: ${o.sub_office_name})`, false])
  left.forEach(([t, b], i) => { doc.setFont('helvetica', b ? 'bold' : 'normal'); doc.text(String(t || ''), x, cy + i * lh * k) })
  const right = [`Indent No: ${inv.no} / ${inv.year || ''}`, `Date: ${fmtDate(inv.date)}`, `Office ID: ${o.office_id || ''}`]
  doc.setFont('helvetica', 'normal')
  right.forEach((t, i) => doc.text(t, x + w, cy + i * lh * k, { align: 'right' }))
  cy += Math.max(left.length, right.length) * lh * k - lh * 0.5 + 1

  autoTable(doc, {
    startY: cy, margin: { left: x, right: doc.internal.pageSize.getWidth() - x - w }, theme: 'grid',
    styles: { fontSize: fs, textColor: 0, lineColor: 0, lineWidth: 0.2, cellPadding: fs > 8 ? 1.5 : small ? 0.7 : 1 },
    headStyles: { fillColor: 255, textColor: 0, fontStyle: 'bold' },
    columnStyles: { 0: { cellWidth: 12 }, 3: { halign: 'right' } },
    head: [['S.No', 'Item', 'Description', 'Qty', 'Unit', 'Remarks']],
    body: inv.lines.map((l, i) => {
      const it = items[l.item_ref] || {}
      return [i + 1, it.name || '', it.description || '', fmtNum(l.qty, Number(l.qty) % 1 ? 2 : 0), it.unit_type || '', [l.remarks, l.purchase_no].filter(Boolean).join(' · ')]
    }),
  })
  cy = doc.lastAutoTable.finalY + lh + 1

  const uniq = [...new Set(inv.lines.map((l) => l.item_ref))].map((id) => items[id]).filter(Boolean)
  const notes = []
  for (const it of uniq) {
    const lines = String(it.instructions || '').split('\n').filter((s) => s.trim())
    if (it.warranty_period && !/nil/i.test(it.warranty_period) && !/warranty/i.test(it.instructions || '')) lines.push(`Warranty period: ${it.warranty_period}`)
    if (lines.length) notes.push([uniq.length > 1 ? it.name : '', lines])
  }
  if (notes.length) {
    doc.setFont('helvetica', 'bold'); doc.text('Instructions', x, cy); cy += lh * k
    if (small) for (const [name, lines] of notes) {
      doc.setFont('helvetica', 'normal')
      for (const t of doc.splitTextToSize(`${name ? `${name}: ` : ''}${lines.join(' ')}`, w)) { doc.text(t, x, cy); cy += lh * k }
    }
    else for (const [name, lines] of notes) {
      if (name) { doc.setFont('helvetica', 'bold'); doc.text(name, x, cy); cy += lh * 1.2 }
      doc.setFont('helvetica', 'normal')
      for (const s of lines) for (const t of doc.splitTextToSize(s, w)) { doc.text(t, x, cy); cy += lh * 1.2 }
    }
  }

  cy += fs > 8 ? 12 : small ? 5 : 8
  const half = (w - 20) / 2
  doc.line(x, cy, x + half, cy); doc.line(x + w - half, cy, x + w, cy)
  doc.setFont('helvetica', 'normal'); doc.setFontSize(fs - 1)
  doc.text(doc.splitTextToSize('Received the above items in good condition. Signature, name & date of receiving officer (with office seal)', half), x, cy + lh)
  doc.text(['For Stock Branch', String(division?.name || '')], x + w - half, cy + lh)
  return cy + lh * 2.2
}
