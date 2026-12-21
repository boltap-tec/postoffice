// Draws a report as PNG images sized for WhatsApp: about 1080 px wide, a long report goes on to more images.
//
// report = { title, sub, division, blocks, foot }
// block  = { stats: [[label, value, tone]] }
//        | { title, cols: ['Office', '#Articles'], rows: [[cell, …] | { group: 'Heading' }], total: [cell, …], empty }   ('#' = number column)
//        | { title, groups: [{ name, items: [text, …] }], empty }                                                         (names side by side)
// A report with its own draw() returns its canvases itself.
// cell   = text | number | { t: text, tone: 'ok' | 'bad' | 'warn', sub: 'small line below' }
import { fmtDate, fmtTime, todayIST } from './utils'

const FONT = "'Segoe UI', Roboto, system-ui, Arial, sans-serif"
const NAVY = '#1F3864', GOLD = '#FFD966', INK = '#1d2330', MUTED = '#5b6472', GRID = '#C9D3E0', BAND = '#DCE6F4', ZEBRA = '#F5F8FC'
const TONE = { ok: '#157f3b', bad: '#c0362c', warn: '#a15c00' }
const PAD = 28, CELL = 12, SIZE = 24, LINE = 30, MIN_W = 1080, RATIO = 1.75

const measure = document.createElement('canvas').getContext('2d')
const setFont = (g, size, bold) => { g.font = `${bold ? '700 ' : ''}${size}px ${FONT}` }
const widthOf = (t, size = SIZE, bold = false) => { setFont(measure, size, bold); return measure.measureText(t).width }

function wrap(text, max, size, bold) {
  const out = []
  let line = ''
  for (const word of String(text).split(/\s+/)) {
    const next = line ? `${line} ${word}` : word
    if (line && widthOf(next, size, bold) > max) { out.push(line); line = word } else line = next
  }
  return [...out, line]
}

const cellOf = (c) => {
  const o = c !== null && typeof c === 'object' ? c : { t: c }
  return { ...o, t: o.t == null ? '' : typeof o.t === 'number' ? o.t.toLocaleString('en-IN') : String(o.t) }
}

function write(g, text, x, y, { size = SIZE, bold, color = INK, align = 'left', max }) {
  setFont(g, size, bold)
  g.fillStyle = color; g.textAlign = align; g.textBaseline = 'middle'
  g.fillText(text, x, y, max)
}
const box = (g, x, y, w, h, fill, stroke) => {
  if (fill) { g.fillStyle = fill; g.fillRect(x, y, w, h) }
  if (stroke) { g.strokeStyle = stroke; g.lineWidth = 1; g.strokeRect(x + 0.5, y + 0.5, w, h) }
}

/* ---------- blocks -> lines. A line is { h, draw(g, y), keep, head }: keep = stay with the next line, head = repeat on a new image ---------- */

const gapLine = (h) => ({ h, draw() {}, gap: true })

function titleLine(title, W) {
  const rows = wrap(title, W - 2 * PAD - 24, 27, true)
  const h = rows.length * 34 + 14
  return { h, keep: true, draw(g, y) {
    box(g, PAD, y, W - 2 * PAD, h, NAVY)
    rows.forEach((t, i) => write(g, t, W / 2, y + 24 + i * 34, { size: 27, bold: true, color: '#fff', align: 'center' }))
  } }
}

const emptyLine = (text, W) => ({ h: 54, draw(g, y) {
  box(g, PAD, y, W - 2 * PAD, 54, '#fff', GRID)
  write(g, text || 'Nil', W / 2, y + 27, { bold: true, align: 'center' })
} })

// Text wraps sooner in a table with many columns, to keep it within the normal image width where possible.
function columnWidths(b) {
  const fits = [340, 240, 160].map((max) => widthsAt(b, max)).find((ws) => ws.reduce((a, w) => a + w, 0) <= MIN_W - 2 * PAD)
  return fits || widthsAt(b, 240)
}

function widthsAt(b, max) {
  return b.cols.map((c, i) => {
    let w = Math.max(...c.replace(/^#/, '').split(' ').map((x) => widthOf(x, 21, true)))
    let word = w
    for (const r of [...b.rows, ...(b.total ? [b.total] : [])]) {
      if (r.group) continue
      const x = cellOf(r[i])
      w = Math.max(w, widthOf(x.t, SIZE, true), x.sub ? widthOf(x.sub, 19) : 0)
      word = Math.max(word, ...x.t.split(' ').map((t) => widthOf(t, SIZE, true)))
    }
    return Math.min(w, Math.max(max, Math.min(word, 340))) + 2 * CELL
  })
}

function tableLines(b, W) {
  const inner = W - 2 * PAD
  const natural = columnWidths(b)
  const scale = inner / natural.reduce((a, w) => a + w, 0)
  const widths = natural.map((w) => w * scale)
  const num = b.cols.map((c) => c.startsWith('#'))
  const at = widths.map((_, i) => PAD + widths.slice(0, i).reduce((a, w) => a + w, 0))

  const heads = b.cols.map((c, i) => wrap(c.replace(/^#/, ''), widths[i] - 2 * CELL, 21, true))
  const headH = Math.max(...heads.map((x) => x.length)) * 26 + 16
  const head = { h: headH, keep: true, draw(g, y) {
    heads.forEach((rows, i) => {
      box(g, at[i], y, widths[i], headH, '#2F5597', GRID)
      const top = y + headH / 2 - ((rows.length - 1) * 26) / 2
      rows.forEach((t, k) => write(g, t, num[i] ? at[i] + widths[i] - CELL : at[i] + CELL, top + k * 26, { size: 21, bold: true, color: '#fff', align: num[i] ? 'right' : 'left', max: widths[i] - 2 * CELL }))
    })
  } }

  const line = (r, k, total) => {
    const cells = b.cols.map((_, i) => {
      const c = cellOf(r[i])
      const bold = total || !!c.tone
      return { ...c, bold, rows: wrap(c.t, widths[i] - 2 * CELL, SIZE, bold), subs: c.sub ? wrap(c.sub, widths[i] - 2 * CELL, 19) : [] }
    })
    const tall = (c) => c.rows.length * LINE + c.subs.length * 24
    const h = Math.max(...cells.map(tall)) + 14
    return { h, head: [head], draw(g, y) {
      cells.forEach((c, i) => {
        box(g, at[i], y, widths[i], h, total ? BAND : k % 2 ? ZEBRA : '#fff', GRID)
        const x = num[i] ? at[i] + widths[i] - CELL : at[i] + CELL
        const o = { align: num[i] ? 'right' : 'left', max: widths[i] - 2 * CELL }
        let yy = y + (h - tall(c)) / 2
        for (const t of c.rows) { write(g, t, x, yy + LINE / 2, { ...o, bold: c.bold, color: TONE[c.tone] || INK }); yy += LINE }
        for (const t of c.subs) { write(g, t, x, yy + 12, { ...o, size: 19, color: MUTED }); yy += 24 }
      })
    } }
  }
  const group = (name) => ({ h: 44, keep: true, head: [head], draw(g, y) {
    box(g, PAD, y, inner, 44, BAND, GRID)
    write(g, name, PAD + CELL, y + 22, { bold: true, color: NAVY, max: inner - 2 * CELL })
  } })

  if (!b.rows.length) return [head, emptyLine(b.empty, W)]
  let k = 0
  const body = b.rows.map((r) => (r.group ? group(r.group) : line(r, k++, false)))
  if (b.total) { body[body.length - 1].keep = true; body.push(line(b.total, 0, true)) }
  return [head, ...body]
}

// Names in 1 to 3 columns under a band per group, so a long nil list stays readable in few images.
function listLines(b, W) {
  const inner = W - 2 * PAD
  if (!b.groups.length) return [emptyLine(b.empty, W)]
  const longest = Math.max(...b.groups.flatMap((x) => x.items.map((t, i) => widthOf(`${i + 1}. ${t}`))))
  const n = Math.max(1, Math.min(3, Math.floor(inner / (longest + 2 * CELL))))
  const w = inner / n
  const band = (name, count, more) => ({ h: 44, keep: true, draw(g, y) {
    box(g, PAD, y, inner, 44, BAND, GRID)
    write(g, `${name}${more ? ' (continued)' : ''}`, PAD + CELL, y + 22, { bold: true, color: NAVY, max: inner - 120 })
    write(g, String(count), W - PAD - CELL, y + 22, { bold: true, color: TONE.bad, align: 'right' })
  } })
  return b.groups.flatMap(({ name, items }) => {
    const out = [band(name, items.length)]
    for (let i = 0; i < items.length; i += n) {
      const cells = Array.from({ length: n }, (_, k) => (i + k < items.length ? wrap(`${i + k + 1}. ${items[i + k]}`, w - 2 * CELL) : []))
      const h = Math.max(...cells.map((c) => c.length)) * LINE + 12
      out.push({ h, head: [band(name, items.length, true)], draw(g, y) {
        cells.forEach((rows, k) => {
          box(g, PAD + k * w, y, w, h, '#fff', GRID)
          rows.forEach((t, j) => write(g, t, PAD + k * w + CELL, y + 6 + LINE / 2 + j * LINE, { max: w - 2 * CELL }))
        })
      } })
    }
    return out
  })
}

function statLines(items, W) {
  const gap = 12
  const n = items.length <= 4 ? items.length : Math.ceil(items.length / 2) > 4 ? 4 : Math.ceil(items.length / 2)
  const out = []
  for (let i = 0; i < items.length; i += n) {
    const row = items.slice(i, i + n)
    const w = (W - 2 * PAD - gap * (row.length - 1)) / row.length
    const labels = row.map(([l]) => wrap(l, w - 20, 20))
    const h = 62 + Math.max(...labels.map((l) => l.length)) * 25
    if (i) out.push(gapLine(gap))
    out.push({ h, draw(g, y) {
      row.forEach(([, value, tone], k) => {
        const x = PAD + k * (w + gap)
        box(g, x, y, w, h, ZEBRA, GRID)
        box(g, x, y, w + 1, 5, TONE[tone] || '#2F5597')
        write(g, cellOf(value).t, x + w / 2, y + 34, { size: 32, bold: true, color: TONE[tone] || NAVY, align: 'center', max: w - 16 })
        labels[k].forEach((t, j) => write(g, t, x + w / 2, y + 68 + j * 25, { size: 20, color: MUTED, align: 'center', max: w - 12 }))
      })
    } })
  }
  return out
}

/* ---------- lines -> images ---------- */

function paginate(lines, max) {
  const pages = [[]]
  let used = 0
  const left = lines.map(() => 0)
  for (let i = lines.length - 1; i >= 0; i--) left[i] = lines[i].h + (left[i + 1] || 0)
  lines.forEach((l, i) => {
    let need = l.h
    for (let k = i; lines[k].keep && lines[k + 1]; k++) need += lines[k + 1].h
    // A few last lines stay on this image rather than make a nearly empty one.
    if (used && used + need > max && used + left[i] > max * 1.25) {
      pages.push([]); used = 0
      if (l.gap) return
      for (const h of l.head || []) { pages.at(-1).push(h); used += h.h }
    }
    pages.at(-1).push(l); used += l.h
  })
  return pages
}

export function drawReport({ title, sub, division, blocks, foot }) {
  const widest = Math.max(0, ...blocks.filter((b) => b.cols).map((b) => columnWidths(b).reduce((a, w) => a + w, 0)))
  const W = Math.ceil(Math.max(MIN_W, widest + 2 * PAD))
  const lines = blocks.flatMap((b, i) => [
    ...(i ? [gapLine(26)] : []),
    ...(b.title ? [titleLine(b.title, W)] : []),
    ...(b.stats ? statLines(b.stats, W) : b.groups ? listLines(b, W) : tableLines(b, W)),
  ])
  const titles = wrap(title, W - 2 * PAD, 38, true)
  const subs = [division, ...[sub].flat()].filter(Boolean).flatMap((t) => wrap(t, W - 2 * PAD, 25))
  const feet = foot ? wrap(foot, W - 2 * PAD, 19) : []
  const headH = 24 + titles.length * 48 + subs.length * 34 + 18
  const footH = 58 + feet.length * 26
  const pages = paginate(lines, W * RATIO - headH - footH)
  const stamp = `Generated on ${fmtDate(todayIST())}, ${fmtTime(Date.now()).split(', ').pop()}`

  return pages.map((page, p) => {
    const H = Math.ceil(headH + 22 + page.reduce((a, l) => a + l.h, 0) + footH)
    const cv = document.createElement('canvas')
    cv.width = W; cv.height = H
    const g = cv.getContext('2d')
    box(g, 0, 0, W, H, '#fff')
    box(g, 0, 0, W, headH, NAVY)
    box(g, 0, headH, W, 7, GOLD)
    let y = 24
    for (const t of titles) { write(g, t, W / 2, y + 24, { size: 38, bold: true, color: '#fff', align: 'center' }); y += 48 }
    for (const t of subs) { write(g, t, W / 2, y + 17, { size: 25, color: GOLD, align: 'center' }); y += 34 }
    y = headH + 22
    for (const l of page) { l.draw(g, y); y += l.h }
    y += 16
    for (const t of feet) { write(g, t, PAD, y + 13, { size: 19, color: MUTED }); y += 26 }
    write(g, stamp, PAD, y + 13, { size: 19, color: MUTED })
    if (pages.length > 1) write(g, `Image ${p + 1} of ${pages.length}`, W - PAD, y + 13, { size: 19, bold: true, color: MUTED, align: 'right' })
    return cv
  })
}

export async function reportFiles(report, name) {
  const pages = report.draw ? report.draw() : drawReport(report)
  return Promise.all(pages.map(async (cv, i) => {
    const blob = await new Promise((res) => cv.toBlob(res, 'image/png'))
    if (!blob) throw new Error('The image could not be made on this device')
    cv.width = 0 // frees the memory on phones
    return new File([blob], `${name}${pages.length > 1 ? `_${i + 1}` : ''}.png`, { type: 'image/png' })
  }))
}
