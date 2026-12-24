import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { finYearStart } from '../../utils'
import { rangeLabel } from '../../components/AadharPerf'
import { monthOf, monthName } from '../../booking'

const day = (iso) => Date.parse(iso) / 86400000

// From and To dates, with buttons for the year and the latest months that the files can give.
export default function RangeBar({ from, to, spans, onPick }) {
  const [draft, setDraft] = useState([from, to])
  useEffect(() => setDraft([from, to]), [from, to])
  const set = (f, t) => { setDraft([f, t]); if (f && t && f <= t) onPick(f, t) }
  const last = spans.reduce((a, s) => (s[1] > a ? s[1] : a), '')
  const year = spans.find((s) => s[1] === last && s[0] === finYearStart(last))
  const months = new Map()
  for (const s of spans) if (s[0] === monthOf(s[1])[0] && !(months.get(s[0])?.[1] > s[1])) months.set(s[0], s)
  const quick = [...(year ? [['Financial year', year]] : []),
    ...[...months.values()].sort((a, b) => b[0].localeCompare(a[0])).slice(0, 4).map((s) => [monthName(s[0]), s])]
  return (
    <>
      <div className="field"><label htmlFor="posb-from">From date</label><input id="posb-from" type="date" value={draft[0]} onChange={(e) => set(e.target.value, draft[1])} /></div>
      <div className="field"><label htmlFor="posb-to">To date</label><input id="posb-to" type="date" value={draft[1]} onChange={(e) => set(draft[0], e.target.value)} /></div>
      {quick.map(([label, [f, t]]) => <button key={f + t} type="button" className={`btn sm ${from === f && to === t ? 'primary' : ''}`} title={rangeLabel(f, t)} onClick={() => onPick(f, t)}>{label}</button>)}
      {draft[0] && draft[1] && draft[1] < draft[0] && <span className="bad-text small">To date is before From date</span>}
    </>
  )
}

// The files give totals of a period, so dates inside a file cannot be separated. Offers the nearest dates that can.
export function NoFigures({ from, to, spans, canEdit, onPick }) {
  const far = ([f, t]) => Math.abs(day(f) - day(from)) + Math.abs(day(t) - day(to))
  const near = [...spans].sort((a, b) => far(a) - far(b)).slice(0, 6)
  return (
    <div className="card">
      <h3>No figures for {rangeLabel(from, to)}</h3>
      <p>Each uploaded file holds one total for its dates, so it cannot be split into shorter dates. {canEdit
        ? <>To see these dates, <Link to="/posb/upload">upload the opened and closed files</Link> for {rangeLabel(from, to)}.</>
        : <>To see these dates, ask a user with Edit access to upload the opened and closed files for {rangeLabel(from, to)}.</>}</p>
      <p><b>Dates you can see now</b></p>
      <div className="row wrap gap">{near.map(([f, t]) => <button key={f + t} type="button" className="btn sm" onClick={() => onPick(f, t)}>{rangeLabel(f, t)}</button>)}</div>
    </div>
  )
}
