import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../supabase'
import { useActiveDivision } from '../hooks'
import { fetchAll, todayIST, errMsg } from '../utils'
import DivisionPicker from '../components/DivisionPicker'
import Toast from '../components/Toast'
import { INPUTS, guessInput, readTable, masterFromOffices, buildReport } from '../mmu/report'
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
  const [files, setFiles] = useState({}) // key -> File
  const [date, setDate] = useState(todayIST())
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

  const addFiles = (list, forced) => {
    const next = { ...files }
    const unknown = []
    for (const f of list) {
      const k = forced || guessInput(f.name)
      if (k) next[k] = f; else unknown.push(f.name)
    }
    setFiles(next); setReport(null)
    if (unknown.length) setToast({ type: 'err', text: `Not recognised: ${unknown.join(', ')} — use the Choose button for that report` })
  }

  const missing = INPUTS.filter((i) => !files[i.key])
  const ready = masterState === 'ready' && !missing.length && date

  const generate = async () => {
    setBusy(true); setReport(null)
    try {
      const data = {}
      for (const i of INPUTS) {
        try { data[i.key] = await readTable(files[i.key]) } catch (e) { throw new Error(`${i.label}: ${errMsg(e)}`) }
      }
      setReport(buildReport(data, master, date))
      setView('mmu')
    } catch (e) { setToast({ type: 'err', text: errMsg(e) }) }
    setBusy(false)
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
              {INPUTS.map((i) => (
                <tr key={i.key}>
                  <td style={{ width: 170 }}><b>{i.label}</b></td>
                  <td>{files[i.key] ? <span className="pill ok">{files[i.key].name}</span> : <span className="pill bad">missing</span>}</td>
                  <td className="right">
                    <label className="btn sm">Choose
                      <input type="file" accept=".csv,.xls,.xlsx,.htm,.html" hidden onChange={(e) => { addFiles([...e.target.files], i.key); e.target.value = '' }} />
                    </label>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card row wrap gap" style={{ alignItems: 'flex-end' }}>
        <div className="field" style={{ margin: 0 }}>
          <label>3. Report date</label>
          <input type="date" value={date} onChange={(e) => { setDate(e.target.value); setReport(null) }} />
        </div>
        <button className="btn primary" disabled={!ready || busy} onClick={generate}>{busy ? 'Generating…' : 'Generate report'}</button>
        {!ready && <span className="muted small">{masterState !== 'ready' ? 'Select a division with Office Details first.' : missing.length ? `Missing: ${missing.map((m) => m.label).join(', ')}` : ''}</span>}
      </div>

      {report && <Results report={report} view={view} setView={setView} onToast={setToast} />}
      <Toast msg={toast} onClose={() => setToast(null)} />
    </>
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
      <b>Drop all 5 files here</b> or click to select them together
      <div className="muted small">Recognised from the file name: parcel, speed, dss, cod, letter</div>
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
        {TABS.map(([id, label]) => (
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
