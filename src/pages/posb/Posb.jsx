import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../../supabase'
import { useActiveDivision } from '../../hooks'
import { useCanEdit } from '../../auth'
import { fetchAll, fmtDate, finYear } from '../../utils'
import DivisionPicker from '../../components/DivisionPicker'
import { rangeLabel } from '../../components/AadharPerf'
import Toast from '../../components/Toast'
import { loadUploads, loadOffices, loadRows, reportDates, officeLines, targetsOf, periodsOf } from '../../posb'
import { PosbHead, posbErr } from './parts'
import Performance from './Performance'
import MasterReport from './MasterReport'
import Targets from './Targets'

const SUBS = { overview: 'Accounts opened, closed and net addition at a glance', report: 'Daily report in the format of the POSB master sheet', targets: 'Net addition targets of each office' }

export default function Posb({ view }) {
  const ctx = useActiveDivision()
  const { divisionId, division } = ctx
  const canEdit = useCanEdit()
  const [picked, setPicked] = useState(() => sessionStorage.getItem('po.posbAsOn') || '')
  const [base, setBase] = useState(null) // { divisionId, uploads, offices, targets }
  const [data, setData] = useState(null) // { key, rows }
  const [error, setError] = useState('')
  const [toast, setToast] = useState(null)
  const [again, setAgain] = useState(0)

  useEffect(() => {
    let live = true
    setError('')
    if (!divisionId) return
    Promise.all([loadUploads(divisionId), loadOffices(divisionId),
      fetchAll(() => supabase.from('posb_targets').select('office_ref, fin_year, month, target').eq('division_id', divisionId).order('office_ref').order('fin_year').order('month'))])
      .then(([uploads, offices, targets]) => { if (live) setBase({ divisionId, uploads, offices, targets }) })
      .catch((e) => { if (live) setError(posbErr(e)) })
    return () => { live = false }
  }, [divisionId, again])

  const ready = base?.divisionId === divisionId ? base : null
  const dates = useMemo(() => (ready ? reportDates(ready.uploads) : []), [ready])
  const asOn = dates.includes(picked) ? picked : dates[0] || ''
  const key = asOn && ready ? `${divisionId}|${asOn}|${ready.uploads.map((u) => u.id).join()}` : ''

  useEffect(() => {
    if (!key) return
    let live = true
    loadRows(ready.uploads, asOn).then((rows) => { if (live) setData({ key, rows }) }).catch((e) => { if (live) setError(posbErr(e)) })
    return () => { live = false }
  }, [key])

  const r = useMemo(() => {
    if (!key || data?.key !== key) return null
    return {
      asOn, periods: periodsOf(asOn), lines: officeLines(ready.offices, ready.uploads, data.rows, asOn),
      targets: targetsOf(ready.targets.filter((t) => t.fin_year === finYear(asOn)), asOn),
    }
  }, [key, data, ready])

  const body = () => {
    if (error) return <div className="error">{error}</div>
    if (!divisionId) return <p className="muted">Select a division.</p>
    if (!ready) return <p className="muted">Loading…</p>
    if (view === 'targets') return <Targets key={divisionId} base={ready} division={division} onToast={setToast} reload={() => setAgain((n) => n + 1)} />
    if (!dates.length) return (
      <div className="card">{ready.uploads.length
        ? 'A report needs both the opened and the closed file for the same dates, starting from 1 April or from the 1st of a month.'
        : 'No POSB data yet.'}{' '}
        {canEdit ? <Link to="/posb/upload">Upload the files</Link> : 'Ask a user with Edit access to upload the files.'}</div>
    )
    if (!r) return <p className="muted">Loading…</p>
    const { month, before } = r.periods
    const loose = r.lines.filter((l) => !l.linked)
    return (
      <>
        {!r.lines[0]?.month && (
          <div className="error warn">
            The uploaded files give one total up to {fmtDate(asOn)}, so this month cannot be shown separately. Upload the opened and closed files for <b>{rangeLabel(...month)}</b>
            {before[1] >= before[0] && <> or for <b>{rangeLabel(...before)}</b></>}; the other part is then worked out by itself.
          </div>
        )}
        {!r.lines[0]?.year && <div className="error warn">Files from {fmtDate(before[0])} are not uploaded, so only this month is shown.</div>}
        {loose.length > 0 && <div className="error warn">{loose.length} bank office{loose.length > 1 ? 's are' : ' is'} not linked in Office Details: {loose.slice(0, 6).map((l) => `${l.name} (${l.code})`).join(', ')}{loose.length > 6 ? '…' : ''}. Fill the SOL ID / BO code of the office there.</div>}
        {view === 'overview' && <Performance r={r} division={division} />}
        {view === 'report' && <MasterReport r={r} division={division} onToast={setToast} />}
      </>
    )
  }

  return (
    <>
      <PosbHead sub={SUBS[view]} chips={[division?.name, view !== 'targets' && asOn && `As on ${fmtDate(asOn)}`]} />
      {(ctx.canPick || (view !== 'targets' && dates.length > 0)) && (
        <div className="card row wrap gap filter-card no-print posb-filter">
          <DivisionPicker ctx={ctx} />
          {view !== 'targets' && dates.length > 0 && (
            <div className="field">
              <label htmlFor="posb-ason">Report as on</label>
              <select id="posb-ason" value={asOn} onChange={(e) => { setPicked(e.target.value); sessionStorage.setItem('po.posbAsOn', e.target.value) }}>
                {dates.map((d) => <option key={d} value={d}>{fmtDate(d)}</option>)}
              </select>
            </div>
          )}
        </div>
      )}
      {body()}
      <Toast msg={toast} onClose={() => setToast(null)} />
    </>
  )
}
