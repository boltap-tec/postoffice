import { useState } from 'react'
import { Link } from 'react-router-dom'
import { downloadCSV, copyText } from '../../utils'
import { Stat, Bar } from '../../components/AadharPerf'
import Icon from '../../components/Icon'
import ImageButton from '../../components/ImageButton'
import { spanLabel, growth } from '../../booking'

const n = (v) => Math.round(v).toLocaleString('en-IN')
const rs = (v) => `₹${n(v)}`
const avg = (v) => Number(v).toLocaleString('en-IN', { maximumFractionDigits: v < 100 ? 1 : 0 })
const sum = (rows, k) => rows.reduce((a, r) => a + r[k], 0)
const two = (v) => Number(v.toFixed(2))
const TYPES = ['HO', 'SO', 'BO']

function Change({ value }) {
  if (value == null) return <span className="muted">—</span>
  return <span className={`nowrap ${value >= 0 ? 'ok-text' : 'bad-text'}`}>{value >= 0 ? '▲' : '▼'} {Math.abs(value).toFixed(0)}%</span>
}

/* ---------- parts of the WhatsApp images ---------- */

const png = (file, what = '') => file.replace(/\.csv$/, what)
const chg = (v) => (v == null ? '—' : { t: `${v >= 0 ? '▲' : '▼'} ${Math.abs(v).toFixed(0)}%`, tone: v >= 0 ? 'ok' : 'bad' })

const subBlock = (subs) => ({
  title: 'Sub division performance', cols: ['Sub division', '#Offices', '#Nil', '#Articles', '#Per day', '#Change', '#Revenue'],
  rows: subs.map((s) => [s.sub, s.offices, s.nil ? { t: s.nil, tone: 'bad' } : 0, n(s.articles), avg(s.perDay), chg(s.change), rs(s.amount)]),
  total: ['Total', sum(subs, 'offices'), sum(subs, 'nil'), n(sum(subs, 'articles')), avg(sum(subs, 'perDay')), chg(growth(sum(subs, 'perDay'), sum(subs, 'prevDay'))), rs(sum(subs, 'amount'))],
})
const productBlock = (rows, title, total) => ({
  title, cols: ['Product', '#Articles', '#Per day', '#Change', '#Offices', '#Revenue'], empty: 'No booking of this product',
  rows: rows.map((p) => [p.product, n(p.articles), avg(p.perDay), chg(p.change), p.offices, rs(p.amount)]),
  total: total && rows.length > 1 ? ['Total', n(sum(rows, 'articles')), avg(sum(rows, 'perDay')), '', '', rs(sum(rows, 'amount'))] : null,
})
const moverBlock = (title, rows, empty) => ({
  title, empty, cols: ['Office', '#Before / day', '#Now / day', '#Change'],
  rows: rows.map((o) => [{ t: o.name, sub: o.sub }, avg(o.prevDay), avg(o.perDay), chg(o.change)]),
})
const officeBlock = (rows, title) => ({
  title, empty: 'No offices', cols: ['#', 'Office', 'Sub division', '#Articles', '#Per day', '#Change', '#Revenue'],
  rows: rows.map((o, i) => [i + 1, o.name, o.sub.replace(/ sub[ -]?division$/i, ''), o.articles ? n(o.articles) : { t: 'Nil', tone: 'bad' }, avg(o.perDay), chg(o.change), rs(o.amount)]),
  total: rows.length > 1 ? ['', `Total, ${rows.length} offices`, '', n(sum(rows, 'articles')), avg(sum(rows, 'perDay')), chg(growth(sum(rows, 'perDay'), sum(rows, 'prevDay'))), rs(sum(rows, 'amount'))] : null,
})

/* ---------- Overview ---------- */

export function Overview({ r, img, file }) {
  const { offices, subs, products, cov, prev, trend } = r
  const articles = sum(offices, 'articles')
  const amount = sum(offices, 'amount')
  const active = offices.filter((o) => o.articles > 0).length
  const ch = prev.days ? growth(articles / cov.days, sum(offices, 'prev') / prev.days) : null
  const diff = (o) => o.perDay - o.prevDay
  const moved = prev.days ? [...offices].sort((a, b) => diff(b) - diff(a)) : []
  const gainers = moved.filter((o) => diff(o) > 0).slice(0, 5)
  const fallers = moved.filter((o) => diff(o) < 0).slice(-5).reverse()
  const image = () => ({
    ...img, title: 'Booking Report',
    blocks: [
      { stats: [['Articles booked', n(articles)], ['Revenue', rs(amount)], ['Articles per day', n(articles / cov.days)],
        ['Change per day', ch == null ? '—' : chg(ch).t, ch == null ? '' : chg(ch).tone], ['Offices that booked', `${active} / ${offices.length}`, 'ok'], ['Nil booking offices', offices.length - active, 'bad']] },
      subBlock(subs),
      ...(prev.days ? [moverBlock('Top gainers', gainers, 'No office has grown'), moverBlock('Biggest falls', fallers, 'No office has fallen')] : []),
      productBlock(products.slice(0, 6), 'Top products by revenue'),
    ],
  })
  return (
    <>
      <div className="row gap booking-tools"><ImageButton label="WhatsApp image of this report" className="btn c-wa" build={image} file={png(file)} /></div>
      <div className="stats booking-stats">
        <Stat icon="mail" label="Articles booked" value={articles} hint={ch == null ? '' : `${ch >= 0 ? '▲' : '▼'} ${Math.abs(ch).toFixed(1)}% per day on last month`} />
        <Stat icon="rupee" label="Revenue" value={Math.round(amount)} money hint={articles ? `₹${(amount / articles).toFixed(1)} per article` : ''} />
        <Stat icon="calendar" label="Articles per day" value={Math.round(articles / cov.days)} hint={`${rs(amount / cov.days)} per day`} />
        <Stat icon="check" tone="ok" label="Offices that booked" value={active} hint={`of ${offices.length} offices`} />
        <Stat icon="alert" tone="bad" label="Nil booking offices" value={offices.length - active} />
      </div>
      <Trend trend={trend} />
      <div className="card">
        <h3><Icon name="layers" size={18} />Sub division performance</h3>
        <div className="row gap booking-tools"><ImageButton build={() => ({ ...img, title: 'Booking: Sub Divisions', blocks: [subBlock(subs)] })} file={png(file, '_subdivisions')} /></div>
        <SubTable subs={subs} amount={amount} />
      </div>
      {prev.days > 0 && (
        <div className="booking-two">
          <Movers title="Top gainers" icon="chart" rows={gainers} empty="No office has grown." />
          <Movers title="Biggest falls" icon="alert" rows={fallers} empty="No office has fallen." />
        </div>
      )}
      <div className="card">
        <h3><Icon name="tag" size={18} />Product share of revenue</h3>
        <ProductTable rows={products.slice(0, 6)} amount={amount} />
        {products.length > 6 && <p className="small"><Link to="/booking/products">See all {products.length} products</Link></p>}
      </div>
    </>
  )
}

// One bar per uploaded file at its average per day, so a month file and a day file can stand side by side.
function Trend({ trend }) {
  const [k, setK] = useState('articles')
  const [hover, setHover] = useState(null)
  if (trend.length < 2) return null
  const val = (t) => t[k] / t.days
  const max = Math.max(...trend.map(val), 1)
  const f = (v) => (k === 'amount' ? rs(v) : n(v))
  const h = trend.find((t) => t.id === hover)
  return (
    <div className="card">
      <h3><Icon name="chart" size={18} />Average per day</h3>
      <div className="row between wrap gap">
        <div className="seg small-seg">
          {[['articles', 'Articles'], ['amount', 'Revenue']].map(([x, l]) => <button key={x} type="button" className={k === x ? 'on' : ''} onClick={() => setK(x)}>{l}</button>)}
        </div>
        <span className="small" aria-live="polite">
          {h ? <><b>{spanLabel(h.from, h.to)}</b>: {f(val(h))} per day{h.days > 1 && ` (${f(h[k])} in ${h.days} days)`}</> : <span className="muted">Point at a bar for details</span>}
        </span>
      </div>
      <div className="bk-scroll">
        <div className="bk-chart" onMouseLeave={() => setHover(null)}>
          {trend.map((t) => (
            <button type="button" key={t.id} className="bk-col" onMouseEnter={() => setHover(t.id)} onFocus={() => setHover(t.id)} onClick={() => setHover(t.id)}
              aria-label={`${spanLabel(t.from, t.to)}: ${f(val(t))} per day`}>
              <span className="bk-plot">
                <span className="bk-bar" style={{ height: `${Math.max(0, (val(t) / max) * 100)}%` }}>{trend.length <= 10 && <span className="bk-val">{f(val(t))}</span>}</span>
              </span>
              <span className="bk-x">{spanLabel(t.from, t.to)}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

function SubTable({ subs, amount }) {
  const total = { offices: sum(subs, 'offices'), nil: sum(subs, 'nil'), articles: sum(subs, 'articles'), amount, perDay: sum(subs, 'perDay'), change: growth(sum(subs, 'perDay'), sum(subs, 'prevDay')) }
  const row = (s, name, cls) => (
    <tr key={name} className={cls}>
      <td><b>{name}</b></td><td className="num">{s.offices}</td><td className="num">{s.nil}</td><td className="num">{n(s.articles)}</td><td className="num">{avg(s.perDay)}</td>
      <td className="num"><Change value={s.change} /></td><td className="num">{rs(s.amount)}</td><td><Bar value={s.amount} total={amount} tone="blue" /></td>
    </tr>
  )
  return (
    <div className="table-wrap">
      <table>
        <thead><tr><th>Sub division</th><th className="num">Offices</th><th className="num">Nil</th><th className="num">Articles</th><th className="num">Per day</th><th className="num">Change</th><th className="num">Revenue</th><th>Revenue share</th></tr></thead>
        <tbody>{subs.map((s) => row(s, s.sub))}{row(total, 'Total', 'total-row')}</tbody>
      </table>
    </div>
  )
}

function Movers({ title, icon, rows, empty }) {
  return (
    <div className="card">
      <h3><Icon name={icon} size={18} />{title}</h3>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Office</th><th className="num">Before / day</th><th className="num">Now / day</th><th className="num">Change</th></tr></thead>
          <tbody>
            {rows.map((o) => (
              <tr key={o.id}><td><b>{o.name}</b><div className="muted small">{o.sub}</div></td><td className="num">{avg(o.prevDay)}</td><td className="num">{avg(o.perDay)}</td><td className="num"><Change value={o.change} /></td></tr>
            ))}
            {!rows.length && <tr><td colSpan={4} className="muted center-text">{empty}</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  )
}

/* ---------- Products ---------- */

function ProductTable({ rows, amount, total }) {
  return (
    <div className="table-wrap">
      <table>
        <thead><tr><th>Product</th><th className="num">Articles</th><th className="num">Per day</th><th className="num">Change</th><th className="num">Offices</th><th className="num">Revenue</th><th className="num">₹ / article</th><th>Revenue share</th></tr></thead>
        <tbody>
          {rows.map((p) => (
            <tr key={p.product}>
              <td><b>{p.product}</b></td><td className="num">{n(p.articles)}</td><td className="num">{avg(p.perDay)}</td><td className="num"><Change value={p.change} /></td><td className="num">{p.offices}</td>
              <td className="num">{rs(p.amount)}</td><td className="num">{p.articles ? (p.amount / p.articles).toFixed(1) : '—'}</td><td><Bar value={p.amount} total={amount} tone="blue" /></td>
            </tr>
          ))}
          {!rows.length && <tr><td colSpan={8} className="muted center-text">No booking of this product.</td></tr>}
          {total && rows.length > 1 && <tr className="total-row"><td>Total</td><td className="num">{n(sum(rows, 'articles'))}</td><td className="num">{avg(sum(rows, 'perDay'))}</td><td /><td /><td className="num">{rs(amount)}</td><td /><td /></tr>}
        </tbody>
      </table>
    </div>
  )
}

const pctCell = (v) => (v == null ? '' : v.toFixed(1))

export function Products({ r, title, file, img }) {
  const exportCsv = () => downloadCSV(file, r.products.map((p) => ({
    Product: p.product, Articles: p.articles, 'Articles per day': two(p.perDay), 'Change %': pctCell(p.change), Offices: p.offices, Revenue: two(p.amount),
  })))
  return (
    <div className="card">
      <h3><Icon name="tag" size={18} />{title}</h3>
      <div className="row gap booking-tools"><button className="btn sm c-green" disabled={!r.products.length} onClick={exportCsv}>Export CSV</button>
        <ImageButton disabled={!r.products.length} build={() => ({ ...img, title: 'Booking: Products', blocks: [productBlock(r.products, 'Product wise booking', true)] })} file={png(file)} /></div>
      <ProductTable rows={r.products} amount={sum(r.products, 'amount')} total />
    </div>
  )
}

/* ---------- Offices ---------- */

const officeCsv = (o, i) => ({
  '#': i + 1, 'Sub Division': o.sub, 'Office ID': o.id, Office: o.name, Type: o.type, Articles: o.articles, 'Articles per day': two(o.perDay), 'Change %': pctCell(o.change), Revenue: two(o.amount),
})

function useOfficeFilter(offices) {
  const [sub, setSub] = useState('')
  const [type, setType] = useState('')
  const [text, setText] = useState('')
  const subs = [...new Set(offices.map((o) => o.sub))].sort()
  const t = text.trim().toLowerCase()
  const rows = offices.filter((o) => (!sub || o.sub === sub) && (!type || o.type === type) && (!t || o.name.toLowerCase().includes(t) || o.id.includes(t)))
  const controls = (
    <>
      <select aria-label="Sub division" value={sub} onChange={(e) => setSub(e.target.value)}><option value="">All sub divisions</option>{subs.map((s) => <option key={s}>{s}</option>)}</select>
      <select aria-label="Office type" value={type} onChange={(e) => setType(e.target.value)}><option value="">HO, SO and BO</option>{TYPES.map((x) => <option key={x}>{x}</option>)}</select>
      <input aria-label="Search office" placeholder="Search office name or ID" value={text} onChange={(e) => setText(e.target.value)} />
    </>
  )
  const note = [sub, type, text.trim() && `"${text.trim()}"`].filter(Boolean).join(', ')
  return { rows, controls, note }
}

const SORTS = [
  ['articles', 'Most articles', (a, b) => b.articles - a.articles],
  ['amount', 'Most revenue', (a, b) => b.amount - a.amount],
  ['gain', 'Most growth per day', (a, b) => (b.perDay - b.prevDay) - (a.perDay - a.prevDay)],
  ['fall', 'Biggest fall per day', (a, b) => (a.perDay - a.prevDay) - (b.perDay - b.prevDay)],
  ['name', 'Sub division, then name', () => 0],
]

export function Offices({ r, title, file, img }) {
  const { rows, controls, note } = useOfficeFilter(r.offices)
  const [sort, setSort] = useState('articles')
  const [, sortName, by] = SORTS.find(([k]) => k === sort)
  const list = [...rows].sort((a, b) => by(a, b) || a.sub.localeCompare(b.sub) || a.name.localeCompare(b.name))
  return (
    <div className="card">
      <h3><Icon name="office" size={18} />{title}</h3>
      <div className="row wrap gap booking-tools">
        {controls}
        <select aria-label="Sort by" value={sort} onChange={(e) => setSort(e.target.value)}>{SORTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <button className="btn sm c-green" disabled={!list.length} onClick={() => downloadCSV(file, list.map(officeCsv))}>Export CSV</button>
        <ImageButton disabled={!list.length} build={() => ({ ...img, title: 'Booking: Offices', blocks: [officeBlock(list, [`Office wise booking (${sortName})`, note].filter(Boolean).join(': '))] })} file={png(file)} />
      </div>
      <OfficeTable rows={list} />
    </div>
  )
}

function OfficeTable({ rows }) {
  return (
    <div className="table-wrap booking-tall">
      <table>
        <thead><tr><th>#</th><th>Office</th><th>Type</th><th>Sub division</th><th className="num">Articles</th><th className="num">Per day</th><th className="num">Change</th><th className="num">Revenue</th></tr></thead>
        <tbody>
          {rows.map((o, i) => (
            <tr key={o.id}>
              <td>{i + 1}</td><td><b>{o.name}</b>{!o.known && <span className="pill warn" style={{ marginLeft: 6 }}>Not in Office Details</span>}</td><td>{o.type}</td><td>{o.sub}</td>
              <td className="num">{o.articles ? n(o.articles) : <span className="pill bad">Nil</span>}</td><td className="num">{avg(o.perDay)}</td><td className="num"><Change value={o.change} /></td><td className="num">{rs(o.amount)}</td>
            </tr>
          ))}
          {!rows.length && <tr><td colSpan={8} className="muted center-text">No offices.</td></tr>}
          {rows.length > 1 && (
            <tr className="total-row">
              <td /><td colSpan={3}>Total, {rows.length} offices</td><td className="num">{n(sum(rows, 'articles'))}</td><td className="num">{avg(sum(rows, 'perDay'))}</td>
              <td className="num"><Change value={growth(sum(rows, 'perDay'), sum(rows, 'prevDay'))} /></td><td className="num">{rs(sum(rows, 'amount'))}</td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  )
}

/* ---------- Nil & low booking ---------- */

export function NilLow({ r, title, file, img, division, onToast }) {
  const [limit, setLimit] = useState('10')
  const [show, setShow] = useState('nil')
  const { rows, controls, note } = useOfficeFilter(r.offices)
  const max = Number(limit) || 0
  const nil = rows.filter((o) => !o.articles)
  const low = rows.filter((o) => o.articles > 0 && o.articles <= max)
  const list = [...(show === 'nil' ? nil : low)].sort((a, b) => a.sub.localeCompare(b.sub) || TYPES.indexOf(a.type) - TYPES.indexOf(b.type) || a.name.localeCompare(b.name))
  const stopped = nil.filter((o) => o.prev > 0).length
  const copy = async () => {
    const lines = [`*${division?.name}: ${show === 'nil' ? 'Nil booking offices' : `Offices with 1 to ${max} articles`}*`, title]
    for (const sub of new Set(list.map((o) => o.sub))) {
      const group = list.filter((o) => o.sub === sub)
      lines.push('', `*${sub}* (${group.length})`, ...group.map((o, i) => `${i + 1}. ${o.name}${show === 'nil' ? '' : `: ${o.articles}`}`))
    }
    if (await copyText(lines.join('\n'))) onToast({ text: 'List copied, paste it in WhatsApp' })
  }
  const heading = show === 'nil' ? 'Nil Booking Offices' : `Offices with 1 to ${max} articles`
  const listImage = () => ({
    ...img, title: heading, sub: [title, note],
    blocks: [
      { stats: [['Offices', rows.length], ['Booked', rows.length - nil.length, 'ok'], ['Nil booking', nil.length, 'bad'], ...(show === 'nil' ? [] : [[`1 to ${max} articles`, low.length, 'warn']])] },
      { title: `${heading} (${list.length})`, groups: [...new Set(list.map((o) => o.sub))].map((s) => ({ name: s, items: list.filter((o) => o.sub === s).map((o) => (show === 'nil' ? o.name : `${o.name}: ${o.articles}`)) })) },
    ],
  })
  const nilRow = (name, subs) => {
    const all = sum(subs, 'offices')
    const none = sum(subs, 'nil')
    const count = (t, i) => subs.reduce((a, s) => a + s.nilBy[t][i], 0)
    return [name, ...TYPES.map((t) => `${count(t, 1)} / ${count(t, 0)}`), { t: none, tone: none ? 'bad' : 'ok' }, `${all ? Math.round(((all - none) / all) * 100) : 0}%`]
  }
  const subImage = () => ({
    ...img, title: 'Nil Booking by Sub Division',
    blocks: [{ title: 'Nil offices / total offices', cols: ['Sub division', ...TYPES.map((t) => `#${t}`), '#All nil', '#Offices that booked'], rows: r.subs.map((s) => nilRow(s.sub, [s])), total: r.subs.length > 1 ? nilRow('Total', r.subs) : null }],
  })
  return (
    <>
      <div className="card">
        <h3><Icon name="layers" size={18} />Nil booking by sub division</h3>
        <div className="row gap booking-tools"><ImageButton build={subImage} file={png(file, '_subdivisions')} /></div>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Sub division</th>{TYPES.map((t) => <th key={t} className="num">{t} nil / total</th>)}<th className="num">All nil</th><th>Offices that booked</th></tr></thead>
            <tbody>
              {r.subs.map((s) => (
                <tr key={s.sub}><td><b>{s.sub}</b></td>{TYPES.map((t) => <td key={t} className="num">{s.nilBy[t][1]} / {s.nilBy[t][0]}</td>)}<td className="num">{s.nil}</td><td><Bar value={s.offices - s.nil} total={s.offices} /></td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <div className="card">
        <h3><Icon name="alert" size={18} />{title}</h3>
        <div className="row wrap gap booking-tools">
          <div className="seg small-seg">
            <button type="button" className={show === 'nil' ? 'on' : ''} onClick={() => setShow('nil')}>Nil ({nil.length})</button>
            <button type="button" className={show === 'low' ? 'on' : ''} onClick={() => setShow('low')}>1 to {max} articles ({low.length})</button>
          </div>
          <label className="row gap small">Low limit <input className="bk-limit" inputMode="numeric" value={limit} onChange={(e) => setLimit(e.target.value.replace(/\D/g, '').slice(0, 5))} /></label>
          {controls}
          <button className="btn sm" disabled={!list.length} onClick={copy}>Copy as text</button>
          <ImageButton disabled={!list.length} build={listImage} file={png(file, show === 'nil' ? '_nil' : '_low')} />
          <button className="btn sm c-green" disabled={!list.length} onClick={() => downloadCSV(file, list.map(officeCsv))}>Export CSV</button>
        </div>
        {show === 'nil' && stopped > 0 && <p className="warn-text small">{stopped} of these offices booked last month but have nothing in this period.</p>}
        <OfficeTable rows={list} />
      </div>
    </>
  )
}
