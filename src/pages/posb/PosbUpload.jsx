import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../../supabase'
import { useActiveDivision } from '../../hooks'
import { todayIST, fmtTime, fmtDate, finYear, finYearStart } from '../../utils'
import DivisionPicker from '../../components/DivisionPicker'
import { rangeLabel } from '../../components/AadharPerf'
import Toast from '../../components/Toast'
import Icon from '../../components/Icon'
import { addDays, monthOf, daysBetween } from '../../booking'
import { readPosbFile, suggestLinks, loadUploads, loadOffices, typeOf, FULL } from '../../posb'
import { PosbHead, posbErr } from './parts'

const n = (v) => Number(v).toLocaleString('en-IN')
const KINDS = ['opened', 'closed']

export default function PosbUpload() {
  const ctx = useActiveDivision()
  const { divisionId, division } = ctx
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [files, setFiles] = useState({}) // { opened: { name, rows, accounts } | { name, error }, closed }
  const [picks, setPicks] = useState({}) // office chosen by the user for a bank code
  const [base, setBase] = useState(null) // { uploads, offices }
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [toast, setToast] = useState(null)
  const request = useRef(0)

  const load = useCallback(async () => {
    const id = ++request.current
    if (!divisionId) return
    try {
      const [uploads, offices] = await Promise.all([loadUploads(divisionId), loadOffices(divisionId)])
      if (id === request.current) { setBase({ uploads, offices }); setError('') }
    } catch (e) { if (id === request.current) setError(posbErr(e)) }
  }, [divisionId])
  useEffect(() => { setBase(null); setFiles({}); setPicks({}); load() }, [load])

  const today = todayIST()
  const quick = [['1 April to today', finYearStart(), today], ['This month', monthOf(today)[0], today], ['Last month', ...monthOf(addDays(monthOf(today)[0], -1))], ['Today', today, today]]
  const dateStop = !from || !to ? 'First give the From date and To date of the report' : to < from ? 'To date is before From date'
    : to > today ? 'To date cannot be in the future' : finYear(from) !== finYear(to) ? 'Both dates must be in the same financial year (April to March)' : ''

  const choose = (kind) => async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    let got
    try { got = { name: file.name, ...(await readPosbFile(file)) } } catch (err) { got = { name: file.name, error: posbErr(err) } }
    setFiles((f) => ({ ...f, [kind]: got }))
  }
  const chosen = KINDS.filter((k) => files[k]?.rows)
  const swapped = KINDS.some((k) => files[k] && new RegExp(k === 'opened' ? 'clos' : 'open', 'i').test(files[k].name))
  const same = chosen.length === 2 && JSON.stringify(files.opened.rows) === JSON.stringify(files.closed.rows)
  const old = chosen.filter((k) => base?.uploads.some((u) => u.kind === k && u.from_date === from && u.to_date === to))
  const links = useMemo(() => (base ? suggestLinks(KINDS.flatMap((k) => files[k]?.rows || []), base.offices) : []), [base, files])
  const officeOf = (l) => picks[l.code] ?? l.office
  const usedTwice = links.map(officeOf).filter((id, i, a) => id && a.indexOf(id) !== i)
  const check = links.filter((l) => !l.sure)
  const sure = links.length - check.length
  // Offices already matched by name are not offered again.
  const matched = new Set(links.filter((l) => l.sure).map((l) => l.office))
  const stop = dateStop || (KINDS.some((k) => files[k]?.error) ? 'Correct the file shown in red' : !chosen.length ? 'Choose the files' : same ? 'Both files are the same. Choose the opened file and the closed file.' : usedTwice.length ? 'The same office is chosen for two bank offices' : '')

  const save = async () => {
    const ask = [
      ...(swapped ? ['The file names suggest that the opened and closed files are interchanged.'] : []),
      ...old.map((k) => `${FULL[k]} for ${rangeLabel(from, to)} is already uploaded and will be replaced.`),
      ...(chosen.length === 1 ? [`Only the ${chosen[0]} file is chosen. The report needs both.`] : []),
    ]
    if (ask.length && !window.confirm(`${ask.join('\n')}\n\nContinue?`)) return
    setBusy(true)
    try {
      const { error: e } = await supabase.rpc('posb_save', {
        p_division: divisionId, p_from: from, p_to: to, p_replace: old.length > 0,
        p_files: chosen.map((kind) => ({ kind, file: files[kind].name, rows: files[kind].rows })),
        p_links: links.filter(officeOf).map((l) => ({ office: officeOf(l), code: l.code, name: l.name })),
      })
      if (e) throw e
      setToast({ text: `Saved for ${rangeLabel(from, to)}` })
      setFiles({}); setPicks({}); setFrom(''); setTo('')
      await load()
    } catch (e) { setToast({ type: 'err', text: posbErr(e) }) } finally { setBusy(false) }
  }

  const remove = async (u) => {
    if (!window.confirm(`Delete ${FULL[u.kind].toLowerCase()} for ${rangeLabel(u.from_date, u.to_date)} (${n(u.accounts)} accounts)?`)) return
    const { error: e } = await supabase.from('posb_uploads').delete().eq('id', u.id)
    setToast(e ? { type: 'err', text: posbErr(e) } : { text: 'Deleted' })
    load()
  }

  return (
    <>
      <PosbHead sub="Upload the opened and closed reports of a period" chips={[division?.name]} />
      {ctx.canPick && <div className="card filter-card"><DivisionPicker ctx={ctx} /></div>}
      {error && <div className="error">{error}</div>}
      {divisionId && !error && (
        <>
          <div className="card">
            <h3><Icon name="calendar" size={18} />1. Dates of the report</h3>
            <p className="muted small">Give the same From and To date that you selected in Finacle. The file itself has no date.</p>
            <div className="row wrap gap posb-filter">
              <div className="field"><label htmlFor="pu-from">From date</label><input id="pu-from" type="date" value={from} max={today} disabled={busy} onChange={(e) => setFrom(e.target.value)} /></div>
              <div className="field"><label htmlFor="pu-to">To date</label><input id="pu-to" type="date" value={to} min={from} max={today} disabled={busy} onChange={(e) => setTo(e.target.value)} /></div>
              {quick.map(([l, f, t]) => <button key={l} type="button" className={`btn sm ${from === f && to === t ? 'primary' : ''}`} disabled={busy} onClick={() => { setFrom(f); setTo(t) }}>{l}</button>)}
            </div>
            {dateStop ? (from || to) && <p className="bad-text small">{dateStop}</p> : <p className="ok-text small">{rangeLabel(from, to)}, {daysBetween(from, to)} day{from === to ? '' : 's'}</p>}
          </div>

          <div className="card">
            <h3><Icon name="upload" size={18} />2. Files (Product Wise A/C Report)</h3>
            {dateStop && <p className="muted small">Give the dates first, then choose the files.</p>}
            <div className="posb-files">
              {KINDS.map((k) => (
                <div key={k} className="subcard">
                  <div className="row between wrap gap"><b>{FULL[k]}</b>
                    <label className={`btn sm ${dateStop || busy || !base ? 'disabled' : 'primary'}`} style={dateStop || busy || !base ? { opacity: .5 } : undefined}>{files[k] ? 'Change file' : 'Choose file'}<input type="file" accept=".xlsx,.csv" hidden disabled={!!dateStop || busy || !base} onChange={choose(k)} aria-label={`${FULL[k]} file`} /></label></div>
                  {files[k] && <div className="small">{files[k].name}</div>}
                  {files[k]?.rows && <div className="ok-text small">{n(files[k].rows.length)} offices, {n(files[k].accounts)} accounts</div>}
                  {files[k]?.error && <div className="bad-text small">{files[k].error}</div>}
                </div>
              ))}
            </div>
            {chosen.length > 0 && <p className="muted small">Accounts are added up from the office rows, because the Total line printed in the file is not reliable.</p>}
            {swapped && <p className="bad-text small">Check the files: a name says opened / closed but it is chosen on the other side.</p>}

            {sure > 0 && <p className="small">{sure} offices are matched by name. Their SOL ID / BO code and Finacle name will be filled in Office Details.</p>}
            {check.length > 0 && base && (
              <>
                <p className="small"><b>Check these {check.length} offices.</b> The name in Finacle is different from Office Details. This is asked only once.</p>
                <div className="table-wrap" style={{ marginBottom: 12 }}>
                  <table>
                    <thead><tr><th>Name in Finacle</th><th>Code</th><th>S.O in Finacle</th><th>Office in Office Details</th></tr></thead>
                    <tbody>{check.map((l) => (
                      <tr key={l.code}><td><b>{l.name}</b></td><td>{l.code}</td><td>{l.so_name}</td><td>
                        <select value={officeOf(l)} disabled={busy} aria-label={`Office of ${l.name}`} onChange={(e) => setPicks({ ...picks, [l.code]: e.target.value })}>
                          <option value="">Not linked</option>
                          {base.offices.filter((o) => typeOf(o) && !o.bo_code && !matched.has(o.id) && (typeOf(o) === 'BO') === !!l.so_name).map((o) => <option key={o.id} value={o.id}>{o.office_name}{o.sub_office_name && typeOf(o) === 'BO' ? ` (${o.sub_office_name})` : ''}</option>)}
                        </select></td></tr>
                    ))}</tbody>
                  </table>
                </div>
              </>
            )}
            {old.length > 0 && <p className="warn-text small">Already uploaded for these dates: {old.join(' and ')}. Saving will replace it.</p>}
            <div className="row wrap gap" style={{ alignItems: 'center' }}>
              <button className="btn primary" disabled={!!stop || busy || !base} onClick={save}>{busy ? 'Saving…' : 'Save'}</button>
              {stop && <span className="muted small">{stop}</span>}
            </div>
          </div>

          <div className="card">
            <h3><Icon name="layers" size={18} />Uploaded data</h3>
            <p className="muted small">Any dates can be uploaded, also overlapping ones: nothing is counted twice. With 1 April to 30 November and 1 April to 23 December, the portal works out 1 to 23 December.</p>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Dates</th><th>Report</th><th className="num">Offices</th><th className="num">Accounts</th><th>File</th><th>Uploaded</th><th /></tr></thead>
                <tbody>
                  {[...(base?.uploads || [])].sort((a, b) => b.to_date.localeCompare(a.to_date) || a.from_date.localeCompare(b.from_date) || b.kind.localeCompare(a.kind)).map((u) => (
                    <tr key={u.id}><td className="nowrap"><b>{rangeLabel(u.from_date, u.to_date)}</b></td><td>{FULL[u.kind]}</td><td className="num">{n(u.row_count)}</td><td className="num">{n(u.accounts)}</td>
                      <td><span className="clip" title={u.file_name}>{u.file_name}</span></td><td className="nowrap">{fmtTime(u.created_at)}</td>
                      <td className="right"><button className="btn sm danger" disabled={busy} onClick={() => remove(u)} aria-label={`Delete ${u.kind} ${fmtDate(u.from_date)} to ${fmtDate(u.to_date)}`}>Delete</button></td></tr>
                  ))}
                  {!base?.uploads.length && <tr><td colSpan={7} className="muted center-text">{base ? 'Nothing uploaded yet.' : 'Loading…'}</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
      <Toast msg={toast} onClose={() => setToast(null)} />
    </>
  )
}
