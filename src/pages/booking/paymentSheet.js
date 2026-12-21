// The division report as an image in the office's own format: blue title, grey headings, black lines.
const FONT = "'Segoe UI', Roboto, system-ui, Arial, sans-serif"
const HEADS = [['Division', 'Name'], ['Cash', '(Cnt)'], ['QR Scan', '(Cnt)'], ['SBIPOS', '(Cnt)'], ['Total', 'Transaction'], ['% of Digital', 'Transaction']]
const SIZE = 32, PAD = 14, TITLE_H = 60, HEAD_H = 104, ROW_H = 58

export function drawPaymentSheet(title, rows) {
  const cv = document.createElement('canvas')
  const g = cv.getContext('2d')
  const font = (bold) => { g.font = `${bold ? '700 ' : ''}${SIZE}px ${FONT}` }
  font(true)
  const width = (t) => g.measureText(t).width
  const widths = HEADS.map((h, i) => Math.ceil(Math.max(130, ...h.map(width), ...rows.map((r) => width(r[i]))) + 2 * PAD))
  const short = Math.max(1080, width(title) + 2 * PAD) - widths.reduce((a, w) => a + w, 0)
  if (short > 0) widths.forEach((w, i) => { widths[i] = w + Math.ceil(short / widths.length) })
  const W = widths.reduce((a, w) => a + w, 0)
  cv.width = W + 2
  cv.height = TITLE_H + HEAD_H + rows.length * ROW_H + 2

  const cell = (x, y, w, h, fill) => {
    g.fillStyle = fill; g.fillRect(x + 1, y + 1, w, h)
    g.strokeStyle = '#000'; g.lineWidth = 2; g.strokeRect(x + 1, y + 1, w, h)
    g.fillStyle = '#000'
  }
  g.textBaseline = 'middle'
  cell(0, 0, W, TITLE_H, '#9BC2E6')
  font(true); g.textAlign = 'center'; g.fillText(title, W / 2, TITLE_H / 2 + 2)
  let x = 0
  widths.forEach((w, i) => {
    cell(x, TITLE_H, w, HEAD_H, '#C9C9C9')
    font(true); g.textAlign = 'left'
    HEADS[i].forEach((t, k) => g.fillText(t, x + PAD, TITLE_H + 34 + k * 40))
    rows.forEach((r, k) => {
      const y = TITLE_H + HEAD_H + k * ROW_H
      cell(x, y, w, ROW_H, '#fff')
      font(r.bold)
      g.textAlign = i ? 'right' : 'left'
      g.fillText(r[i], i ? x + w - PAD : x + PAD, y + ROW_H / 2 + 2)
    })
    x += w
  })
  return [cv]
}
