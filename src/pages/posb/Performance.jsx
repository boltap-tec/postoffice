import { Fragment, useRef, useState } from 'react'
import { Stat, rangeLabel } from '../../components/AadharPerf'
import Icon from '../../components/Icon'
import ImageButton from '../../components/ImageButton'
import { opened, closed, net, sum, pct, subsOf, shortSub, schemesOf, schemeName, targetBasis } from '../../posb'

const P = 'range'
const n = (v) => (v == null ? '—' : v.toLocaleString('en-IN'))
const signed = (v) => (v == null ? '—' : `${v > 0 ? '+' : ''}${n(v)}`)
const toneOf = (v) => (v < 0 ? 'bad-text' : v > 0 ? 'ok-text' : 'muted')
const Net = ({ v }) => <b className={toneOf(v)}>{signed(v)}</b>
const cell = (v) => ({ t: signed(v), tone: v < 0 ? 'bad' : 'ok' })
const MEDAL = ['🥇', '🥈', '🥉']
const TYPES = [['', 'All offices'], ['SO', 'H.O and S.Os'], ['BO', 'Branch offices']]
const PAGE = 25

export default function Performance({ r, division }) {
  const [scheme, setScheme] = useState('')
  const [type, setType] = useState('')
  const [sub, setSub] = useState('')
  const [status, setStatus] = useState('')
  const [find, setFind] = useState('')
  const [sort, setSort] = useState(['net', -1])
  const [open, setOpen] = useState('')
  const [all, setAll] = useState(false)
  const table = useRef(null)
  const { lines, targets, periods } = r
  const [from, to] = periods[P]
  const span = rangeLabel(from, to)
  const O = (l) => opened(l, P, scheme), C = (l) => closed(l, P, scheme), N = (l) => net(l, P, scheme)
  // Targets are for all schemes together, for a whole year or a month.
  const basis = scheme ? null : targetBasis(from, to)
  const goalOf = (list) => { const t = basis ? list.map((l) => targets[l.id]?.[basis]).filter((v) => v != null) : []; return t.length ? t.reduce((a, v) => a + v, 0) : null }
  const doneOf = (list) => pct(sum(list, N), goalOf(list))
  const pctText = (v) => (v == null ? '—' : `${v.toFixed(1)}%`)

  const ofType = lines.filter((l) => !type || (l.type === 'BO') === (type === 'BO'))
  const list = ofType.filter((l) => !sub || l.sub === sub)
  const total = { o: sum(list, O), c: sum(list, C), n: sum(list, N) }
  const goal = goalOf(list)

  const race = subsOf(ofType).map((s) => {
    const x = ofType.filter((l) => l.sub === s)
    return { sub: s, offices: x.length, o: sum(x, O), c: sum(x, C), n: sum(x, N), avg: sum(x, N) / x.length, done: doneOf(x) }
  })
  const byTarget = race.length > 0 && race.every((s) => s.done != null)
  race.sort((a, b) => (byTarget ? b.done - a.done : b.avg - a.avg))

  const schemes = schemesOf(list).map((s) => ({ s, name: schemeName(s), o: sum(list, (l) => opened(l, P, s)), c: sum(list, (l) => closed(l, P, s)) }))
    .sort((a, b) => (b.o - b.c) - (a.o - a.c))
  const every = { o: sum(list, (l) => opened(l, P)), c: sum(list, (l) => closed(l, P)) }

  const ranked = [...list].sort((a, b) => N(b) - N(a) || O(b) - O(a) || a.name.localeCompare(b.name))
  const place = new Map(ranked.map((l, i) => [l.id, i + 1]))
  const top = ranked.filter((l) => N(l) > 0).slice(0, 3)
  const STATUS = { up: (l) => N(l) > 0, down: (l) => N(l) < 0, none: (l) => !O(l) }
  const count = (k) => list.filter(STATUS[k]).length
  const tag = (l) => (N(l) < 0 ? ['down', 'Losing'] : !O(l) ? ['none', 'None opened'] : N(l) > 0 ? ['up', 'Growing'] : ['', 'No change'])

  const VALUE = { net: N, opened: O, closed: C, target: (l) => doneOf([l]) ?? -Infinity, name: (l) => l.name }
  const q = find.trim().toLowerCase()
  const shown = ranked.filter((l) => (!status || STATUS[status](l)) && (!q || `${l.name} ${l.so || ''} ${l.code || ''}`.toLowerCase().includes(q)))
  const [by, dir] = sort
  shown.sort((a, b) => { const x = VALUE[by](a), y = VALUE[by](b); return x === y ? 0 : dir * (by === 'name' ? x.localeCompare(y) : x < y ? -1 : 1) })
  const page = all ? shown : shown.slice(0, PAGE)

  const toTable = () => table.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  // Losing offices are listed with the biggest loss first.
  const showStatus = (k) => { setStatus(k); setSort(['net', k === 'down' ? 1 : -1]) }
  const pickStatus = (k) => { showStatus(status === k ? '' : k); toTable() }
  const showOffice = (l) => { setStatus(''); setFind(l.name); setOpen(l.id); toTable() }
  const Head = ({ k, children, num }) => (
    <th className={num ? 'num' : ''} aria-sort={by === k ? (dir < 0 ? 'descending' : 'ascending') : 'none'}>
      <button type="button" onClick={() => setSort([k, by === k ? -dir : k === 'name' ? 1 : -1])}>{children}{by === k ? (dir < 0 ? ' ↓' : ' ↑') : ''}</button>
    </th>
  )

  const what = [scheme ? schemeName(scheme) : 'All schemes', sub ? shortSub(sub) : 'all sub divisions', type ? TYPES.find((t) => t[0] === type)[1] : 'all offices'].join(', ')
  const image = () => {
    const officeRows = (x) => x.map((l, i) => [i + 1, { t: l.name, sub: shortSub(l.sub) }, n(O(l)), n(C(l)), cell(N(l))])
    const cols = ['#', 'Office', '#Opened', '#Closed', '#Net']
    return {
      title: 'POSB Performance', sub: `${span}. ${what}`, division: division?.name,
      blocks: [
        { stats: [['Accounts opened', n(total.o)], ['Accounts closed', n(total.c)], ['Net addition', signed(total.n), total.n < 0 ? 'bad' : 'ok'],
          ['Offices growing', count('up'), 'ok'], ['Offices losing', count('down'), 'bad'], ['Opened no account', count('none'), 'bad']] },
        ...(!sub ? [{ title: 'Sub division ranking', cols: ['#', 'Sub division', '#Opened', '#Closed', '#Net', '#Per office', ...(byTarget ? ['#Target %'] : [])],
          rows: race.map((s, i) => [i + 1, shortSub(s.sub), n(s.o), n(s.c), cell(s.n), s.avg.toFixed(1), ...(byTarget ? [pctText(s.done)] : [])]) }] : []),
        ...(!scheme ? [{ title: 'Scheme wise', cols: ['Scheme', '#Opened', '#Closed', '#Net'], rows: schemes.map((x) => [x.name, n(x.o), n(x.c), cell(x.o - x.c)]) }] : []),
        { title: 'Top 10 offices', cols, rows: officeRows(ranked.filter(STATUS.up).slice(0, 10)), empty: 'No office has a net addition' },
        { title: 'Offices losing the most', cols, rows: officeRows([...ranked].reverse().filter(STATUS.down).slice(0, 10)), empty: 'No office is losing accounts' },
      ],
      foot: 'Net addition = accounts opened less accounts closed.',
    }
  }

  return (
    <>
      <div className="card row wrap gap filter-card no-print posb-filter">
        <div className="field">
          <label htmlFor="posb-sub">Sub division</label>
          <select id="posb-sub" value={sub} onChange={(e) => setSub(e.target.value)}>
            <option value="">All sub divisions</option>{subsOf(lines).map((s) => <option key={s} value={s}>{shortSub(s)}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="posb-scheme">Scheme</label>
          <select id="posb-scheme" value={scheme} onChange={(e) => setScheme(e.target.value)}>
            <option value="">All schemes</option>{schemesOf(lines).map((s) => <option key={s} value={s}>{schemeName(s)}</option>)}
          </select>
        </div>
        <div className="seg small-seg wrap-seg">
          {TYPES.map(([k, l]) => <button key={k} type="button" className={type === k ? 'on' : ''} onClick={() => setType(k)}>{l}</button>)}
        </div>
        <ImageButton label="WhatsApp image of this report" className="btn c-wa" build={image} file={`POSB_performance_${from}_to_${to}`} />
      </div>

      <p className="posb-head-line">{n(total.o)} opened, {n(total.c)} closed: net <span className={toneOf(total.n)}>{signed(total.n)}</span> accounts in {n(list.length)} offices
        <span className="muted small" style={{ display: 'block', fontWeight: 400 }}>{span}. {what}</span></p>
      <div className="stats posb-stats">
        <Stat icon="plus" tone="info" label="Accounts opened" value={total.o} />
        <Stat icon="close" tone="amber" label="Accounts closed" value={total.c} />
        <Stat icon="rupee" tone={total.n < 0 ? 'bad' : 'violet'} label="Net addition" value={total.n} hint={goal != null ? `${pctText(pct(total.n, goal))} of target ${n(goal)}` : 'Opened less closed'} />
        <Stat icon="check" tone="ok" label="Offices growing" value={count('up')} hint="Tap to list them" active={status === 'up'} onClick={() => pickStatus('up')} />
        <Stat icon="alert" tone="bad" label="Offices losing" value={count('down')} hint="Closed more than opened" active={status === 'down'} onClick={() => pickStatus('down')} />
        <Stat icon="office" tone="teal" label="Opened no account" value={count('none')} hint="Tap to list them" active={status === 'none'} onClick={() => pickStatus('none')} />
      </div>

      {top.length > 0 && (
        <div className="posb-podium" aria-label="Top offices">
          {top.map((l, i) => (
            <button key={l.id} type="button" className={`posb-step p${i + 1}`} onClick={() => showOffice(l)}>
              <span className="medal">{MEDAL[i]}</span><b>{l.name}</b><small>{shortSub(l.sub)}</small>
              <span className="big">{signed(N(l))}</span><small>{n(O(l))} opened, {n(C(l))} closed</small>
            </button>
          ))}
        </div>
      )}

      <div className="card">
        <h3><Icon name="layers" size={18} />Sub division ranking</h3>
        <p className="muted small">Ranked by {byTarget ? '% of target achieved' : 'net addition per office, which is fair to small sub divisions'}. Tap one to see only its offices.</p>
        <div className="posb-cards">
          {race.map((s, i) => (
            <button key={s.sub} type="button" aria-pressed={sub === s.sub} className={`posb-card${sub === s.sub ? ' on' : ''}`} onClick={() => setSub(sub === s.sub ? '' : s.sub)}>
              <b>{MEDAL[i] || `${i + 1}.`} {shortSub(s.sub)}</b>
              <span className={`big ${toneOf(s.n)}`}>{signed(s.n)}</span>
              <small>{n(s.o)} opened, {n(s.c)} closed</small>
              <small>{s.avg.toFixed(1)} per office, {s.offices} offices{s.done != null ? `, ${pctText(s.done)} of target` : ''}</small>
            </button>
          ))}
        </div>
      </div>

      <div className="card">
        <h3><Icon name="rupee" size={18} />Scheme wise net addition</h3>
        <p className="muted small">Tap a scheme to rank all offices on it.</p>
        <div className="posb-cards small">
          {[{ s: '', name: 'All schemes', ...every }, ...schemes].map((x) => (
            <button key={x.s} type="button" aria-pressed={scheme === x.s} className={`posb-card${scheme === x.s ? ' on' : ''}`} onClick={() => setScheme(x.s)}>
              <b>{x.name}</b><span className={`big ${toneOf(x.o - x.c)}`}>{signed(x.o - x.c)}</span>
              <small>{n(x.o)} opened</small><small>{n(x.c)} closed</small>
            </button>
          ))}
        </div>
      </div>

      <div className="card" ref={table} style={{ scrollMarginTop: 70 }}>
        <h3><Icon name="office" size={18} />All office performance</h3>
        <div className="row wrap gap posb-filter no-print" style={{ marginBottom: 12 }}>
          <div className="field grow"><label htmlFor="posb-find">Find an office</label><input id="posb-find" type="search" placeholder="Office, S.O or code" value={find} onChange={(e) => setFind(e.target.value)} /></div>
          <div className="seg small-seg wrap-seg">
            {[['', 'All', list.length], ['up', 'Growing', count('up')], ['down', 'Losing', count('down')], ['none', 'Opened none', count('none')]].map(([k, l, c]) => (
              <button key={k} type="button" className={status === k ? 'on' : ''} onClick={() => showStatus(k)}>{l} ({c})</button>
            ))}
          </div>
        </div>
        <p className="muted small">Tap an office to see its schemes, or a heading to sort.</p>
        <div className="table-wrap">
          <table className="posb-offices">
            <thead><tr><th>Rank</th><Head k="name">Office</Head><Head k="opened" num>Opened</Head><Head k="closed" num>Closed</Head><Head k="net" num>Net</Head>{goal != null && <Head k="target" num>Target %</Head>}<th>Result</th></tr></thead>
            <tbody>
              {page.map((l) => {
                const [tone, label] = tag(l)
                const rank = place.get(l.id)
                return (
                  <Fragment key={l.id}>
                    <tr>
                      <td>{N(l) > 0 && MEDAL[rank - 1]} {rank}</td>
                      <td><button type="button" className="posb-open" aria-expanded={open === l.id} onClick={() => setOpen(open === l.id ? '' : l.id)}>{l.name}</button><div className="muted small">{l.type}, {shortSub(l.sub)}</div></td>
                      <td className="num">{n(O(l))}</td><td className="num">{n(C(l))}</td><td className="num"><Net v={N(l)} /></td>
                      {goal != null && <td className="num">{pctText(doneOf([l]))}</td>}
                      <td><span className={`posb-tag ${tone}`}>{label}</span></td>
                    </tr>
                    {open === l.id && <tr><td colSpan={goal != null ? 7 : 6}><Split l={l} /></td></tr>}
                  </Fragment>
                )
              })}
              {!shown.length && <tr><td colSpan={goal != null ? 7 : 6} className="muted center-text">No office matches.</td></tr>}
            </tbody>
          </table>
        </div>
        {shown.length > PAGE && <div className="center-text no-print"><button type="button" className="btn" onClick={() => setAll(!all)}>{all ? `Show first ${PAGE}` : `Show all ${n(shown.length)} offices`}</button></div>}
      </div>
    </>
  )
}

// Schemes of one office.
function Split({ l }) {
  const list = schemesOf([l])
  if (!list.length) return <span className="muted small">No account opened or closed in these dates.</span>
  return <div className="posb-split">{list.map((s) => <span key={s}><b>{schemeName(s)}</b> <Net v={net(l, P, s)} /> ({n(opened(l, P, s))} opened, {n(closed(l, P, s))} closed)</span>)}</div>
}
