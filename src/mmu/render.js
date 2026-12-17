// Draws report blocks as a PNG poster (canvas) and writes them to a styled .xlsx — all in the browser.

const FONT = "'Segoe UI', system-ui, Roboto, Arial, sans-serif"
const GOLD = '#FFD966'
const hx = (h) => (h ? '#' + h : null)
const fmtVal = (v, isPct) => (isPct && typeof v === 'number' ? v.toFixed(2) : String(v))

// ---------------- PNG poster ----------------
export function drawPoster(out, division) {
  const { blocks, widths: allW, subtitle, foot } = out
  const rh = 48, pad = 40, gap = 50, top = 190
  const W = allW.reduce((a, b) => a + b) + 2 * pad
  const nrows = blocks.reduce((s, b) => s + 2 + Math.max(b.rows.length, 1), 0)
  const H = top + nrows * rh + gap * (blocks.length - 1) + (foot ? 90 : 40)
  const cv = document.createElement('canvas')
  cv.width = W; cv.height = H
  const g = cv.getContext('2d')
  const font = (bold, size) => (g.font = `${bold ? 'bold ' : ''}${size}px ${FONT}`)
  const text = (t, x, y, align = 'center', color = '#000') => {
    g.fillStyle = color; g.textAlign = align; g.textBaseline = 'middle'; g.fillText(t, x, y)
  }
  const rect = (x, y, w, h, fill, stroke) => {
    if (fill) { g.fillStyle = fill; g.fillRect(x, y, w, h) }
    if (stroke) { g.strokeStyle = stroke; g.lineWidth = 1; g.strokeRect(x + 0.5, y + 0.5, w, h) }
  }
  const round = (x, y, w, h, r, fill) => {
    g.fillStyle = fill; g.beginPath(); g.roundRect(x, y, w, h, r); g.fill()
  }

  rect(0, 0, W, H, '#fff')
  rect(0, 0, W, 130, '#1F3864')
  rect(0, 130, W, 8, GOLD)
  font(true, 40); text(`MMU ${division}`, W / 2, 45, 'center', '#fff')
  font(false, 28); text(subtitle, W / 2, 95, 'center', GOLD)

  const grid = '#C9D3E0'
  let y = top
  blocks.forEach((b, i) => {
    const th = b.theme, widths = b.widths || allW
    if (i) y += gap
    round(pad, y - 4, W - 2 * pad, rh + 4, 10, hx(th.title))
    font(true, 25); text(b.title, W / 2, y + rh / 2 - 2, 'center', '#fff')
    y += rh
    let x = pad
    b.heads.forEach((h, c) => {
      const w = widths[c]
      rect(x, y, w, rh, hx(th.head), hx(th.title))
      const color = hx(th.headText) || '#fff'
      font(true, 22)
      if (g.measureText(h).width > w - 16 && h.includes(' ')) { // long heading -> two lines
        const words = h.split(' ')
        let cut = 1, best = Infinity
        for (let k = 1; k < words.length; k++) {
          const d = Math.abs(words.slice(0, k).join(' ').length - h.length / 2)
          if (d < best) { best = d; cut = k }
        }
        font(true, 19)
        text(words.slice(0, cut).join(' '), x + w / 2, y + rh / 2 - 11, 'center', color)
        text(words.slice(cut).join(' '), x + w / 2, y + rh / 2 + 11, 'center', color)
      } else if (c === 0 && b.heads.length > 6 && typeof b.rows[0]?.vals[0] === 'string') {
        text(h, x + 12, y + rh / 2, 'left', color)
      } else text(h, x + w / 2, y + rh / 2, 'center', color)
      x += w
    })
    y += rh
    if (!b.rows.length) {
      rect(pad, y, W - 2 * pad, rh, '#fff', grid)
      font(true, 22); text(b.empty || 'Nil', W / 2, y + rh / 2)
      y += rh
      return
    }
    const bc = b.bar
    const mx = bc != null ? Math.max(0, ...b.rows.map((r) => r.vals[bc])) : 0
    for (const r of b.rows) {
      x = pad
      r.vals.forEach((v, c) => {
        const w = widths[c]
        rect(x, y, w, rh, hx(r.fills[c]) || '#fff', grid)
        if (c === bc && mx) round(x + 5, y + 9, (w - 10) * v / mx, rh - 18, 6, hx(b.theme.bar))
        const isPct = b.pct.has(c)
        font(r.bold || (c === r.vals.length - 1 && isPct && bc == null), 23)
        const color = hx(r.colors[c]) || '#000', t = fmtVal(v, isPct)
        if (typeof v === 'string') text(t, x + 12, y + rh / 2, 'left', color)
        else if (c === 0) text(t, x + w / 2, y + rh / 2, 'center', color)
        else text(t, x + w - 12, y + rh / 2, 'right', color)
        x += w
      })
      y += rh
    }
  })
  if (foot) { font(false, 21); text(foot, W / 2, H - 45, 'center', '#595959') }
  return cv
}

export const canvasBlob = (cv) => new Promise((res) => cv.toBlob(res, 'image/png'))

// ---------------- Excel ----------------
const XFONT = 'Times New Roman'
const base = { fontFamily: XFONT, borderColor: '#A6A6A6', borderStyle: 'thin', alignVertical: 'center' }

function bar(text, ncol, fill, size, color = '#FFFFFF') {
  const first = { ...base, value: text, columnSpan: ncol, fontWeight: 'bold', backgroundColor: fill, textColor: color, fontSize: size, align: 'center', height: 22 }
  return [first, ...Array(ncol - 1).fill(null)] // merged cells must be null
}

function sheetData({ title, blocks, gap = 1 }) {
  const ncolAll = Math.max(...blocks.map((b) => b.heads.length))
  const data = []
  if (title) data.push(bar(title, ncolAll, '#1F3864', 13))
  blocks.forEach((b, i) => {
    if (i || title) for (let k = 0; k < (i ? gap : 0); k++) data.push([null])
    const n = b.heads.length
    data.push(bar(b.title, n, hx(b.theme.title), 12))
    data.push(b.heads.map((h) => ({ ...base, value: h, fontWeight: 'bold', backgroundColor: hx(b.theme.head),
      textColor: hx(b.theme.headText) || '#FFFFFF', align: 'center', wrap: true })))
    if (!b.rows.length) { data.push([{ ...base, value: b.empty || 'Nil', columnSpan: n, fontWeight: 'bold', align: 'center' }, ...Array(n - 1).fill(null)]); return }
    for (const r of b.rows) {
      data.push(r.vals.map((v, c) => {
        const isPct = b.pct.has(c)
        const cell = { ...base, value: v, type: typeof v === 'number' ? Number : String,
          align: typeof v === 'string' ? 'left' : c === 0 ? 'center' : 'right' }
        if (r.fills[c]) cell.backgroundColor = hx(r.fills[c])
        if (r.colors[c]) cell.textColor = hx(r.colors[c])
        if (r.bold || (isPct && c === n - 1)) cell.fontWeight = 'bold'
        if (isPct) cell.format = '0.00'
        return cell
      }))
    }
  })
  return data
}

export async function xlsxBlob(sheets) {
  const { default: writeExcelFile } = await import('write-excel-file/browser')
  const arg = sheets.map((s) => ({
    sheet: s.sheet, data: sheetData(s), columns: s.widths.map((width) => ({ width })),
    showGridLines: false, ...(s.sticky ? { stickyRowsCount: s.sticky } : {}),
  }))
  return writeExcelFile(arg, { fontFamily: XFONT, fontSize: 11 }).toBlob()
}

export function saveBlob(blob, filename) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = filename
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}
