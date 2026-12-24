import { useState } from 'react'
import { Stat, Bar, rangeLabel } from '../../components/AadharPerf'
import Icon from '../../components/Icon'
import ImageButton from '../../components/ImageButton'
import { opened, closed, net, sum, pct, subsOf, shortSub, schemesOf, schemeName } from '../../posb'

const n = (v) => (v == null ? '—' : v.toLocaleString('en-IN'))
const signed = (v) => (v == null ? '—' : `${v > 0 ? '+' : ''}${n(v)}`)
const Net = ({ v }) => <b className={v < 0 ? 'bad-text' : v > 0 ? 'ok-text' : 'muted'}>{signed(v)}</b>
const tone = (v) => ({ t: signed(v), tone: v < 0 ? 'bad' : 'ok' })
const PLACE = ['🥇', '🥈', '🥉']

export default function Performance({ r, division }) {
  const [want, setBasis] = useState('year')
  const [scheme, setScheme] = useState('')
  const [type, setType] = useState('BO')
  const { lines, targets, periods, asOn } = r
  const basis = lines[0]?.[want] ? want : lines[0]?.year ? 'year' : 'month'
  const O = (l) => opened(l, basis, scheme), C = (l) => closed(l, basis, scheme), N = (l) => net(l, basis, scheme)
  const all = { opened: sum(lines, O), closed: sum(lines, C), net: sum(lines, N) }
  // Targets are for all schemes together, so they are shown only then.
  const goalOf = (list) => { const t = scheme ? [] : list.map((l) => targets[l.id]?.[basis]).filter((v) => v != null); return t.length ? t.reduce((a, v) => a + v, 0) : null }
  const goal = goalOf(lines)
  const active = lines.filter((l) => O(l) > 0).length
  const minus = lines.filter((l) => N(l) < 0)

  // Offices per sub division differ, so the race is run on the average of an office.
  const race = subsOf(lines).map((s) => {
    const list = lines.filter((l) => l.sub === s)
    const g = goalOf(list), v = sum(list, N)
    return { sub: s, offices: list.length, opened: sum(list, O), closed: sum(list, C), net: v, goal: g, done: pct(v, g), avg: v / list.length, nil: list.filter((l) => !O(l)).length }
  })
  const byTarget = race.every((s) => s.done != null)
  race.sort((a, b) => (byTarget ? b.done - a.done : b.avg - a.avg))

  const schemes = schemesOf(lines).map((s) => ({ s, name: schemeName(s), o: sum(lines, (l) => opened(l, basis, s)), c: sum(lines, (l) => closed(l, basis, s)) }))
    .filter((x) => x.o || x.c).sort((a, b) => b.o - a.o || b.c - a.c)
  const max = Math.max(1, ...schemes.flatMap((x) => [x.o, x.c]))

  const ofType = lines.filter((l) => (type === 'BO' ? l.type === 'BO' : l.type !== 'BO'))
  const best = [...ofType].filter((l) => N(l) > 0).sort((a, b) => N(b) - N(a) || O(b) - O(a)).slice(0, 10)
  const worst = [...ofType].filter((l) => N(l) < 0).sort((a, b) => N(a) - N(b)).slice(0, 10)
  const nil = ofType.filter((l) => !O(l))

  const top = schemes[0]
  const leak = [...schemes].filter((x) => x.c > x.o).sort((a, b) => (b.c - b.o) - (a.c - a.o))[0]
  const lift = [...lines].sort((a, b) => N(b) - N(a)).slice(0, 10)
  const facts = [
    all.opened > 0 && [`${Math.round((all.closed / all.opened) * 100)} closed for every 100 opened`, `${n(all.opened)} opened, ${n(all.closed)} closed`],
    !scheme && top?.o > 0 && [`${top.name} leads`, `${Math.round((top.o / all.opened) * 100)}% of all accounts opened`],
    !scheme && leak && [`${leak.name} is shrinking`, `${n(leak.c - leak.o)} more closed than opened`],
    all.net > 0 && [`Top 10 offices: ${signed(sum(lift, N))}`, `against ${signed(all.net)} for the whole division`],
  ].filter(Boolean)

  const span = rangeLabel(...periods[basis])
  const what = scheme ? schemeName(scheme) : 'All schemes'
  const raceBlock = {
    title: 'Sub division ranking', cols: ['#', 'Sub division', '#Opened', '#Closed', '#Net', '#Per office', ...(goal != null ? ['#Target', '#%'] : [])],
    rows: race.map((s, i) => [i + 1, shortSub(s.sub), n(s.opened), n(s.closed), tone(s.net), s.avg.toFixed(1), ...(goal != null ? [n(s.goal), s.done == null ? '—' : `${s.done.toFixed(1)}%`] : [])]),
    total: ['', 'Total', n(all.opened), n(all.closed), signed(all.net), (all.net / lines.length).toFixed(1), ...(goal != null ? [n(goal), `${pct(all.net, goal)?.toFixed(1) ?? '—'}%`] : [])],
  }
  const listBlock = (title, rows, empty) => ({ title, empty, cols: ['#', 'Office', '#Opened', '#Closed', '#Net'], rows: rows.map((l, i) => [i + 1, { t: l.name, sub: shortSub(l.sub) }, n(O(l)), n(C(l)), tone(N(l))]) })
  const image = () => ({
    title: 'POSB Performance', sub: `${what}, ${span}`, division: division?.name,
    blocks: [
      { stats: [['Accounts opened', n(all.opened)], ['Accounts closed', n(all.closed)], ['Net addition', signed(all.net), all.net < 0 ? 'bad' : 'ok'],
        ['Offices that opened', `${active} / ${lines.length}`, 'ok'], ['Offices in minus', minus.length, 'bad'], ['Target achieved', goal == null ? '—' : `${pct(all.net, goal)?.toFixed(1)}%`]] },
      raceBlock,
      ...(!scheme ? [{ title: 'Scheme wise', cols: ['Scheme', '#Opened', '#Closed', '#Net'], rows: schemes.map((x) => [x.name, n(x.o), n(x.c), tone(x.o - x.c)]) }] : []),
      listBlock(`Top ${type === 'BO' ? 'B.Os' : 'H.O / S.Os'}`, best, 'No office has a net addition'),
      listBlock(`${type === 'BO' ? 'B.Os' : 'H.O / S.Os'} losing accounts`, worst, 'No office is in minus'),
    ],
    foot: `Net addition = accounts opened less accounts closed. Report as on ${rangeLabel(asOn, asOn)}.`,
  })

  return (
    <>
      <div className="card row wrap gap filter-card no-print posb-filter">
        <div className="seg small-seg">
          {[['year', 'Financial year'], ['month', 'This month']].map(([k, l]) => <button key={k} type="button" className={basis === k ? 'on' : ''} disabled={!lines[0]?.[k]} onClick={() => setBasis(k)}>{l}</button>)}
        </div>
        <div className="field">
          <label htmlFor="posb-scheme">Scheme</label>
          <select id="posb-scheme" value={scheme} onChange={(e) => setScheme(e.target.value)}>
            <option value="">All schemes</option>{schemesOf(lines).map((s) => <option key={s} value={s}>{schemeName(s)}</option>)}
          </select>
        </div>
        <ImageButton label="WhatsApp image of this report" className="btn c-wa" build={image} file={`POSB_performance_${asOn}`} />
        <span className="muted small">{what}, {span}</span>
      </div>

      <div className="stats">
        <Stat icon="plus" tone="info" label="Accounts opened" value={all.opened} />
        <Stat icon="close" tone="amber" label="Accounts closed" value={all.closed} />
        <Stat icon="chart" tone={all.net < 0 ? 'bad' : 'ok'} label="Net addition" value={all.net} hint={goal != null ? `${pct(all.net, goal)?.toFixed(1) ?? '—'}% of target ${n(goal)}` : 'No target set'} />
        <Stat icon="check" tone="ok" label="Offices that opened accounts" value={active} hint={`of ${lines.length} offices`} />
        <Stat icon="alert" tone="bad" label="Offices in minus" value={minus.length} hint="More closed than opened" />
      </div>

      {facts.length > 0 && <div className="posb-facts">{facts.map(([a, b]) => <div key={a} className="posb-fact"><b>{a}</b><span className="muted small">{b}</span></div>)}</div>}

      <div className="card">
        <h3><Icon name="layers" size={18} />Sub division ranking</h3>
        <p className="muted small">Ranked by {byTarget ? '% of target achieved' : 'net addition per office, so a sub division with more offices has no advantage'}.</p>
        <div className="posb-race">
          {race.map((s, i) => (
            <div key={s.sub} className={`posb-lane${i === 0 ? ' first' : ''}`}>
              <div className="posb-place">{PLACE[i] || ''} Rank {i + 1}</div>
              <b>{shortSub(s.sub)}</b>
              <div className="posb-big">{signed(s.net)}</div>
              <div className="muted small">{n(s.opened)} opened, {n(s.closed)} closed</div>
              <div className="muted small">{s.avg.toFixed(1)} per office, {s.nil} of {s.offices} offices opened none</div>
              {s.done != null && <div style={{ marginTop: 8 }}><Bar pct={Math.round(s.done)} tone="blue" /><span className="muted small">Target {n(s.goal)}</span></div>}
            </div>
          ))}
        </div>
      </div>

      {!scheme && (
        <div className="card">
          <h3><Icon name="chart" size={18} />Opened and closed by scheme</h3>
          <div className="posb-key"><span><i className="posb-o" />Opened</span><span><i className="posb-c" />Closed</span><span className="muted">Right side: net addition</span></div>
          <div className="posb-bars">
            {schemes.map((x) => (
              <div key={x.s} className="posb-row" title={`${x.name} (${x.s}): ${n(x.o)} opened, ${n(x.c)} closed, net ${signed(x.o - x.c)}`}>
                <b>{x.name}</b>
                <div className="posb-pair">
                  <div><span className="posb-o" style={{ width: `${(x.o / max) * 85}%` }} />{n(x.o)}</div>
                  <div><span className="posb-c" style={{ width: `${(x.c / max) * 85}%` }} />{n(x.c)}</div>
                </div>
                <Net v={x.o - x.c} />
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="seg small-seg no-print" style={{ marginBottom: 12 }}>
        {[['BO', 'Branch offices'], ['SO', 'H.O and S.Os']].map(([k, l]) => <button key={k} type="button" className={type === k ? 'on' : ''} onClick={() => setType(k)}>{l}</button>)}
      </div>
      <div className="posb-two">
        <OfficeList title="Champions" icon="check" rows={best} {...{ O, C, N }} medals empty="No office has a net addition." />
        <OfficeList title="Losing accounts" icon="alert" rows={worst} {...{ O, C, N }} empty="No office is in minus." />
      </div>
      <details className="card">
        <summary><b>{nil.length} {type === 'BO' ? 'branch offices' : 'H.O / S.Os'} opened no account</b></summary>
        {subsOf(nil).map((s) => <p key={s} className="small"><b>{shortSub(s)}:</b> {nil.filter((l) => l.sub === s).map((l) => l.name).join(', ')}</p>)}
      </details>
    </>
  )
}

function OfficeList({ title, icon, rows, O, C, N, medals, empty }) {
  return (
    <div className="card">
      <h3><Icon name={icon} size={18} />{title}</h3>
      <div className="table-wrap">
        <table>
          <thead><tr><th>#</th><th>Office</th><th className="num">Opened</th><th className="num">Closed</th><th className="num">Net</th></tr></thead>
          <tbody>
            {rows.map((l, i) => (
              <tr key={l.id}><td>{(medals && PLACE[i]) || i + 1}</td><td><b>{l.name}</b><div className="muted small">{shortSub(l.sub)}</div></td><td className="num">{n(O(l))}</td><td className="num">{n(C(l))}</td><td className="num"><Net v={N(l)} /></td></tr>
            ))}
            {!rows.length && <tr><td colSpan={5} className="muted center-text">{empty}</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  )
}
