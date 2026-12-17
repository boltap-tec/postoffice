import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../supabase'
import { useActiveDivision } from '../hooks'
import { fetchAll, todayIST, errMsg } from '../utils'
import DivisionPicker from '../components/DivisionPicker'
import Toast from '../components/Toast'
import { INPUTS, guessInput, readTable, parseMaster, buildReport } from '../mmu/report'
import { drawPoster, canvasBlob, xlsxBlob, saveBlob } from '../mmu/render'

// MMU Daily Report. Report-only: the day's files are read in the browser and the
// reports are downloaded. Nothing is uploaded or saved to Supabase.
// Only the master office list (office id -> sub division / type) is remembered on this device.

const MASTER_KEY = 'mmu.master'

function loadSavedMaster() {
  try { return JSON.parse(localStorage.getItem(MASTER_KEY)) } catch { return null }
}

export default function MmuReport() {
  const ctx = useActiveDivision()
  const [source, setSource] = useState(() => localStorage.getItem('mmu.source') || 'file')
  const [fileMaster, setFileMaster] = useState(loadSavedMaster)
  const [portalMaster, setPortalMaster] = useState(null)
  const [files, setFiles] = useState({}) // key -> File
  const [date, setDate] = useState(todayIST())
  const [report, setReport] = useState(null)
  const [busy, setBusy] = useState(false)
  const [toast, setToast] = useState(null)
  const [view, setView] = useState('mmu')
  const master = source === 'file' ? fileMaster : portalMaster

  useEffect(() => { localStorage.setItem('mmu.source', source) }, [source])

  // Office Details from the portal (read only) as master.
  useEffect(() => {
    if (source !== 'portal' || !ctx.divisionId) { setPortalMaster(null); return }
    fetchAll(() => supabase.from('offices').select('office_id, office_type, sub_division').eq('division_id', ctx.divisionId).order('office_id'))
      .then((rows) => {
        const offices = {}
        for (const o of rows) if (o.office_id && o.sub_division) offices[String(Number(o.office_id) || o.office_id)] = [o.sub_division, (o.office_type || '').toUpperCase()]
        setPortalMaster(Object.keys(offices).length ? { division: ctx.division?.name || 'Division', offices } : null)
      })
      .catch((e) => setToast({ type: 'err', text: errMsg(e) }))
  }, [source, ctx.divisionId, ctx.division?.name])

  const masterInfo = useMemo(() => {
    if (!master) return null
    const subs = {}
    for (const [s] of Object.values(master.offices)) subs[s] = (subs[s] || 0) + 1
    return { n: Object.keys(master.offices).length, subs: Object.entries(subs).sort() }
  }, [master])

  const pickMaster = async (file) => {
    if (!file) return
    try {
      const m = parseMaster(await readTable(file))
      localStorage.setItem(MASTER_KEY, JSON.stringify(m))
      setFileMaster(m)
      setToast({ text: `Master loaded: ${Object.keys(m.offices).length} offices` })
    } catch (e) { setToast({ type: 'err', text: errMsg(e) }) }
  }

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
  const ready = master && !missing.length && date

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
        <h3>1. Master data (office → sub division)</h3>
        <div className="row wrap gap" style={{ marginBottom: 10 }}>
          <label className="row gap"><input type="radio" checked={source === 'file'} onChange={() => setSource('file')} /> Master data file</label>
          <label className="row gap"><input type="radio" checked={source === 'portal'} onChange={() => setSource('portal')} /> Office Details in this portal</label>
        </div>
        {source === 'file' ? (
          <div className="row wrap gap" style={{ alignItems: 'center' }}>
            <label className="btn">
              {fileMaster ? 'Change master file' : 'Choose Master data .xls'}
              <input type="file" accept=".xls,.xlsx,.csv,.htm,.html" hidden onChange={(e) => { pickMaster(e.target.files[0]); e.target.value = '' }} />
            </label>
            <span className="muted small">Loaded once and remembered on this device.</span>
          </div>
        ) : <DivisionPicker ctx={ctx} />}
        {masterInfo ? (
          <p className="small" style={{ marginBottom: 0 }}>
            <b>{master.division}</b> — {masterInfo.n} offices · {masterInfo.subs.map(([s, n]) => `${s} (${n})`).join(', ')}
          </p>
        ) : <p className="muted small" style={{ marginBottom: 0 }}>{source === 'file' ? 'No master file loaded yet.' : ctx.divisionId ? 'No offices with sub division found for this division.' : 'Select a division.'}</p>}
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
        {!ready && <span className="muted small">{!master ? 'Load the master data first.' : missing.length ? `Missing: ${missing.map((m) => m.label).join(', ')}` : ''}</span>}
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
    if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: o.name })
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
          {files.map((f) => <button key={f.name} className="btn sm" disabled={working} onClick={() => download(f)}>⬇ {f.name}</button>)}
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
