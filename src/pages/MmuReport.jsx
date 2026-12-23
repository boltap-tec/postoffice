import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../supabase'
import { useActiveDivision } from '../hooks'
import { fetchAll, todayIST, errMsg } from '../utils'
import DivisionPicker from '../components/DivisionPicker'
import Toast from '../components/Toast'
import { INPUTS, assignFile, uniqueDates, readTable, masterFromOffices, buildReport } from '../mmu/report'
import { canShareFiles, shareFiles, inApp } from '../share'
import { drawPoster, canvasBlob, xlsxBlob, saveBlob } from '../mmu/render'

// MMU Daily Report. Report-only: the day's files are read in the browser and the
// reports are downloaded. Nothing is uploaded or saved to Supabase.
// The master list (office id -> sub division / office type) is built automatically
// from the division's Office Details, which are only read.

export default function MmuReport() {
  const ctx = useActiveDivision()
  const [master, setMaster] = useState(null)
  const [masterState, setMasterState] = useState('idle') // idle | loading | ready | empty
  const [files, setFiles] = useState({}) // key -> { name, rows, split }
  const [dates, setDates] = useState(() => Object.fromEntries(INPUTS.map((i) => [i.key, todayIST()]))) // key -> yyyy-mm-dd
  const [report, setReport] = useState(null)
  const [busy, setBusy] = useState(false)
  const [toast, setToast] = useState(null)
  const [view, setView] = useState('mmu')
  const divName = ctx.division?.name || ''

  useEffect(() => {
    setMaster(null); setReport(null)
    if (!ctx.divisionId || !divName) { setMasterState('idle'); return }
    setMasterState('loading')
    fetchAll(() => supabase.from('offices').select('office_id, office_type, sub_division')
      .eq('division_id', ctx.divisionId).order('office_id'))
      .then((rows) => {
        const m = masterFromOffices(rows, divName)
        setMaster(m)
        setMasterState(m.count ? 'ready' : 'empty')
      })
      .catch((e) => { setMasterState('idle'); setToast({ type: 'err', text: errMsg(e) }) })
  }, [ctx.divisionId, divName])

  const masterInfo = useMemo(() => {
    if (!master?.count) return null
    const subs = {}
    let bo = 0
    for (const [s, t] of Object.values(master.offices)) { subs[s] = (subs[s] || 0) + 1; if (t === 'BPO') bo++ }
    return { subs: Object.entries(subs).sort(), bo }
  }, [master])

  // want: undefined (dropped), 'both' (speed + parcel in one file) or an INPUTS key
  const addFiles = async (list, want) => {
    if (!list.length) return
    setBusy(true); setReport(null)
    const add = {}, problems = [], notes = []
    for (const f of list) {
      try {
        const { parts, split, left } = assignFile(f.name, await readTable(f), want)
        const keys = Object.keys(parts)
        if (!keys.length) { problems.push(`${f.name}: not recognised — use the Choose button for that report`); continue }
        for (const k of keys) add[k] = { name: f.name, rows: parts[k], split }
        if (want === 'both' && keys.length === 1) problems.push(`${f.name}: only ${keys[0]} rows found in it`)
        if (left.length) notes.push(`${f.name}: ${left.length} row(s) of other products left out`)
      } catch (e) { problems.push(`${f.name}: ${errMsg(e)}`) }
    }
    setFiles((cur) => ({ ...cur, ...add }))
    setBusy(false)
    if (problems.length || notes.length) setToast({ type: problems.length ? 'err' : undefined, text: [...problems, ...notes].join(' · ') })
  }
  const removeFile = (key) => {
    setFiles((cur) => { const next = { ...cur }; delete next[key]; return next })
    setReport(null)
  }
  const setDate = (keys, value) => {
    setDates((cur) => ({ ...cur, ...Object.fromEntries(keys.map((k) => [k, value])) }))
    setReport(null)
  }

  const have = INPUTS.filter((i) => files[i.key])
  const missing = INPUTS.filter((i) => !files[i.key])
  const noDate = have.filter((i) => !dates[i.key])
  const ready = masterState === 'ready' && have.length > 0 && !noDate.length
  const differ = !noDate.length && uniqueDates(have.map((i) => dates[i.key])).length > 1
  const allDates = uniqueDates(INPUTS.map((i) => dates[i.key]))

  const generate = () => {
    try {
      setReport(buildReport(Object.fromEntries(have.map((i) => [i.key, files[i.key].rows])), master, dates))
      setView('mmu')
    } catch (e) { setReport(null); setToast({ type: 'err', text: errMsg(e) }) }
  }

  return (
    <>
      <div className="crumbs"><Link to="/">Home</Link><span>›</span><b>MMU Daily Report</b></div>
      <p className="muted small" style={{ marginTop: -6 }}>Report only — files are read on this device and nothing is saved to the server.</p>

      <div className="card">
        <h3>1. Division</h3>
        <DivisionPicker ctx={ctx} />
        {masterState === 'loading' && <p className="muted small" style={{ margin: 0 }}>Loading Office Details…</p>}
        {masterState === 'idle' && <p className="muted small" style={{ margin: 0 }}>{ctx.canPick ? 'Select a division.' : 'Your account has no division yet.'}</p>}
        {masterState === 'empty' && (
          <p className="small" style={{ margin: 0, color: 'var(--bad)' }}>
            No offices with a Sub Division found in <Link to="/offices">Office Details</Link> for this division. Add or import them there first.
          </p>
        )}
        {masterInfo && (
          <>
            <p className="small" style={{ margin: 0 }}>
              Offices from <Link to="/offices">Office Details</Link>: <b>{master.count}</b> ({masterInfo.bo} BO) ·{' '}
              {masterInfo.subs.map(([s, n]) => `${s} (${n})`).join(', ')}
            </p>
            {master.skipped > 0 && <p className="muted small" style={{ margin: '4px 0 0' }}>{master.skipped} office(s) without a Sub Division are left out.</p>}
            {!masterInfo.bo && <p className="small" style={{ margin: '4px 0 0', color: 'var(--bad)' }}>No office has Office Type "BPO" — the "AT BO" tables will be empty.</p>}
          </>
        )}
      </div>

      <div className="card">
        <h3>2. Day's downloaded files</h3>
        <DropZone onFiles={(l) => addFiles(l)} />
        <div className="table-wrap" style={{ marginTop: 10 }}>
          <table>
            <tbody>
              <tr>
                <td style={{ width: '17%' }}><b>SPEED + PARCEL</b></td>
                <td className="muted small">Both in one file? Choose it here — it is split into Speed and Parcel.</td>
                <td className="right"><ChooseFile label="Speed + Parcel file" disabled={busy} onFiles={(l) => addFiles(l, 'both')} /></td>
              </tr>
              {INPUTS.map((i) => {
                const f = files[i.key]
                return (
                  <tr key={i.key}>
                    <td><b>{i.label}</b></td>
                    <td>
                      <div className="row wrap gap">
                        <div style={{ flex: '1 1 110px' }}>
                          {f ? <span className="pill ok">{f.name}</span> : <span className="muted small">Not added</span>}
                          {f && <span className="muted small"> {f.rows.length} rows{f.split ? ' (split)' : ''}</span>}
                        </div>
                        <input type="date" style={{ width: 150 }} aria-label={`${i.label} date`} value={dates[i.key]} onChange={(e) => setDate([i.key], e.target.value)} />
                      </div>
                    </td>
                    <td className="right">
                      {f && <button className="btn sm" disabled={busy} aria-label={`Remove ${i.label} file`} onClick={() => removeFile(i.key)}>Remove</button>}{' '}
                      <ChooseFile label={`${i.label} file`} disabled={busy} onFiles={(l) => addFiles(l, i.key)} />
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card">
        {differ && (
          <div className="error warn" role="alert" style={{ marginTop: 0 }}>
            <b>Warning: the files have different dates.</b>{' '}
            {have.map((i) => `${i.label}: ${dates[i.key].split('-').reverse().join('-')}`).join(' · ')}.
            {' '}You can still generate; each table will show its own date.
          </div>
        )}
        <div className="row wrap gap" style={{ alignItems: 'flex-end' }}>
          <div className="field" style={{ margin: 0 }}>
            <label htmlFor="mmu-all-date">3. Same date for all</label>
            <input id="mmu-all-date" type="date" value={allDates.length === 1 ? allDates[0] : ''}
              onChange={(e) => { if (e.target.value) setDate(INPUTS.map((i) => i.key), e.target.value) }} />
          </div>
          <button className="btn primary" disabled={!ready || busy} onClick={generate}>{busy ? 'Reading files…' : 'Generate report'}</button>
          <span className="muted small">
            {masterState !== 'ready' ? 'Select a division with Office Details first.'
              : !have.length ? 'Add at least one file.'
                : noDate.length ? `Select the date for: ${noDate.map((i) => i.label).join(', ')}`
                  : missing.length ? `Report will cover ${have.map((i) => i.label).join(', ')} only.` : ''}
          </span>
        </div>
      </div>

      {report && <Results report={report} view={view} setView={setView} onToast={setToast} />}
      <Toast msg={toast} onClose={() => setToast(null)} />
    </>
  )
}

function ChooseFile({ label, disabled, onFiles }) {
  return (
    <label className="btn sm" style={disabled ? { opacity: 0.5 } : undefined}>Choose
      <input type="file" aria-label={label} accept=".csv,.xls,.xlsx,.htm,.html" hidden disabled={disabled}
        onChange={(e) => { onFiles([...e.target.files]); e.target.value = '' }} />
    </label>
  )
}

function DropZone({ onFiles }) {
  const [over, setOver] = useState(false)
  const input = useRef()
  return (
    <div onClick={() => input.current.click()}
      onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); onFiles([...e.dataTransfer.files]) }}
      style={{ border: `2px dashed ${over ? 'var(--red)' : '#cfd4dc'}`, borderRadius: 10, padding: 18, textAlign: 'center', cursor: 'pointer', background: over ? '#fff4f6' : '#fafbfc' }}>
      <b>Drop one or more files here</b> or click to select them together
      <div className="muted small">Recognised from the file name: parcel, speed, dss, cod, letter. A combined speed + parcel file is split automatically.</div>
      <input ref={input} type="file" multiple accept=".csv,.xls,.xlsx,.htm,.html" hidden onChange={(e) => { onFiles([...e.target.files]); e.target.value = '' }} />
    </div>
  )
}

const TABS = [['mmu', 'MMU Summary'], ['dp', 'Delivery Performance'], ['bottom', 'Bottom 15'],
  ['d0Speed', 'D0 Speed'], ['d0Parcel', 'D0 Parcel'], ['topSpeed', 'Top 15 Speed'], ['topParcel', 'Top 15 Parcel']]

function Results({ report, view, setView, onToast }) {
  const { outputs, division } = report
  const byId = Object.fromEntries(outputs.map((o) => [o.id, o]))
  const cur = byId[view]
  // The Bottom 15 view has one poster per list (Speed Post, Parcel).
  const shareTargets = !cur ? [] : cur.png !== false ? [cur] : outputs.filter((o) => o.id.startsWith('bottom') && o.png !== false)
  const [working, setWorking] = useState(false)

  const pngBlob = (o) => canvasBlob(drawPoster(o, division))
  const files = outputs.flatMap((o) => [
    ...(o.png !== false ? [{ name: `${o.name}.png`, make: () => pngBlob(o) }] : []),
    ...(o.xlsx ? [{ name: `${o.name}.xlsx`, make: () => xlsxBlob(o.xlsx) }] : []),
  ])

  const run = async (fn) => {
    setWorking(true)
    try { await fn() } catch (e) { onToast({ type: 'err', text: errMsg(e) }) }
    setWorking(false)
  }
  const download = (f) => run(async () => saveBlob(await f.make(), f.name))
  const downloadAll = () => run(async () => {
    for (const f of files) { saveBlob(await f.make(), f.name); await new Promise((r) => setTimeout(r, 350)) }
  })
  const share = (o) => run(async () => {
    const file = new File([await pngBlob(o)], `${o.name}.png`, { type: 'image/png' })
    if (canShareFiles([file])) await shareFiles([file], o.name)
    else if (inApp()) throw new Error('This version of the app cannot send images. Install the latest PO Portal APK, or open the website in Chrome.')
    else { saveBlob(file, file.name); onToast({ text: 'Sharing not supported here — image downloaded instead' }) }
  })

  return (
    <>
      <div className="card">
        <div className="row between wrap gap" style={{ marginBottom: 10 }}>
          <h3 style={{ margin: 0 }}>Downloads</h3>
          <button className="btn primary" disabled={working} onClick={downloadAll}>Download all ({files.length})</button>
        </div>
        <div className="row wrap gap">
          {files.map((f) => <button key={f.name} className="btn sm c-teal" disabled={working} onClick={() => download(f)}>⬇ {f.name}</button>)}
        </div>
      </div>

      <div className="row wrap gap" style={{ marginBottom: 10 }}>
        {TABS.filter(([id]) => byId[id]).map(([id, label]) => (
          <button key={id} className={`btn sm${view === id ? ' primary' : ''}`} onClick={() => setView(id)}>{label}</button>
        ))}
      </div>
      {cur && (
        <div className="card">
          <div className="row between wrap gap" style={{ marginBottom: 10 }}>
            <b>{cur.name}</b>
            <div className="row wrap gap">
              {shareTargets.map((o) => (
                <button key={o.id} className="btn sm" disabled={working} onClick={() => share(o)}>
                  Share {shareTargets.length > 1 ? o.blocks[0].title.split(' - ')[0] + ' ' : ''}image
                </button>
              ))}
            </div>
          </div>
          {cur.blocks.map((b, i) => <BlockTable key={i} b={b} />)}
        </div>
      )}
    </>
  )
}

const c = (h) => (h ? '#' + h : undefined)

function BlockTable({ b }) {
  const max = b.bar != null ? Math.max(0, ...b.rows.map((r) => r.vals[b.bar])) : 0
  return (
    <div className="table-wrap" style={{ marginBottom: 16 }}>
      <table style={{ fontSize: 13 }}>
        <thead>
          <tr><th colSpan={b.heads.length} style={{ background: c(b.theme.title), color: '#fff', textAlign: 'center', fontSize: 13, position: 'static' }}>{b.title}</th></tr>
          <tr>{b.heads.map((h) => <th key={h} style={{ background: c(b.theme.head), color: c(b.theme.headText) || '#fff', textAlign: 'center', textTransform: 'none', position: 'static' }}>{h}</th>)}</tr>
        </thead>
        <tbody>
          {!b.rows.length && <tr><td colSpan={b.heads.length} className="center-text"><b>{b.empty || 'Nil'}</b></td></tr>}
          {b.rows.map((r, k) => (
            <tr key={k}>
              {r.vals.map((v, j) => {
                const isPct = b.pct.has(j)
                const style = { background: c(r.fills[j]), color: c(r.colors[j]), fontWeight: r.bold || (isPct && j === r.vals.length - 1) ? 700 : undefined,
                  textAlign: typeof v === 'string' ? 'left' : j === 0 ? 'center' : 'right', whiteSpace: 'nowrap' }
                if (j === b.bar && max) style.background = `linear-gradient(90deg, #${b.theme.bar} ${(v / max) * 100}%, transparent 0)`
                return <td key={j} style={style}>{isPct ? v.toFixed(2) : v}</td>
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
