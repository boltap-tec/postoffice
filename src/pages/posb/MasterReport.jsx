import { useMemo, useState } from 'react'
import { errMsg } from '../../utils'
import ImageButton from '../../components/ImageButton'
import { masterSheets, writeMaster } from '../../posb'

const text = (v) => (v == null ? '—' : typeof v === 'object' ? `${v.pct.toFixed(1)}%` : typeof v === 'number' ? v.toLocaleString('en-IN') : v)

export default function MasterReport({ r, division, onToast }) {
  const [tab, setTab] = useState('division')
  const [limit, setLimit] = useState(10)
  const [wanted, setBasis] = useState('month')
  const first = r.lines[0]
  const basis = first?.[wanted] ? wanted : first?.month ? 'month' : 'year'
  const sheets = useMemo(() => masterSheets(r.lines, r.targets, r.asOn, { limit, basis }), [r, limit, basis])
  const s = sheets.find((x) => x.key === tab) || sheets[0]
  const num = (i) => s.cols[i].startsWith('#')

  const image = () => ({
    title: s.title, division: division?.name, foot: s.note || (s.key === 'division' || s.key.startsWith('sub:') ? 'Net addition = accounts opened less accounts closed, all schemes.' : ''),
    blocks: [{
      title: s.label, cols: s.cols, empty: 'Nil',
      rows: s.rows.map((row) => row.map((v, i) => (num(i) && typeof v === 'number' && v < 0 ? { t: text(v), tone: 'bad' } : text(v)))),
      total: s.total?.map(text),
    }],
  })
  const excel = () => writeMaster(`POSB_MASTER_${division?.slug}_${r.asOn}.xlsx`, sheets).catch((e) => onToast({ type: 'err', text: errMsg(e) }))

  return (
    <>
      <div className="row wrap gap posb-tools no-print">
        <button className="btn c-green" onClick={excel}>Download Excel, all {sheets.length} sheets</button>
        <ImageButton className="btn c-wa" label={`WhatsApp image: ${s.label}`} build={image} file={`POSB_${s.name}_${r.asOn}`} />
      </div>
      <div className="seg wrap-seg posb-tools no-print">
        {sheets.map((x) => <button key={x.key} type="button" className={x === s ? 'on' : ''} onClick={() => setTab(x.key)}>{x.label}</button>)}
      </div>
      <div className="card">
        <h3>{s.title}</h3>
        {s.key === 'below' && (
          <div className="row wrap gap posb-filter no-print" style={{ marginBottom: 12 }}>
            <div className="field"><label htmlFor="posb-limit">Accounts to open</label>
              <input id="posb-limit" className="posb-num" type="number" min="1" max="999" value={limit} onChange={(e) => setLimit(Math.max(1, Math.min(999, Math.floor(Number(e.target.value)) || 1)))} /></div>
            <div className="seg small-seg">
              {[['month', 'This month'], ['year', 'Financial year']].map(([k, l]) => <button key={k} type="button" disabled={!first?.[k]} className={basis === k ? 'on' : ''} onClick={() => setBasis(k)}>{l}</button>)}
            </div>
          </div>
        )}
        {s.note && <p className="muted small">{s.note}</p>}
        <div className="table-wrap posb-tall">
          <table className="posb-sheet">
            <thead><tr>{s.cols.map((c, i) => <th key={c} className={num(i) ? 'num' : ''}>{c.replace(/^#/, '')}</th>)}</tr></thead>
            <tbody>
              {s.rows.map((row, i) => (
                <tr key={i}>{row.map((v, j) => <td key={j} className={`${num(j) ? 'num' : ''}${num(j) && typeof v === 'number' && v < 0 ? ' bad-text' : ''}`}>{j === 1 ? <b>{v}</b> : text(v)}</td>)}</tr>
              ))}
              {!s.rows.length && <tr><td colSpan={s.cols.length} className="muted center-text">Nil</td></tr>}
              {s.total && <tr className="total-row">{s.total.map((v, j) => <td key={j} className={num(j) ? 'num' : ''}>{text(v)}</td>)}</tr>}
            </tbody>
          </table>
        </div>
      </div>
    </>
  )
}
