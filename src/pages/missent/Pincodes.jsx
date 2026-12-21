import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '../../supabase'
import { fmtTime } from '../../utils'
import { readRows } from '../../excel'
import { parsePincodes, missentErr } from '../../missent'
import Toast from '../../components/Toast'
import Icon from '../../components/Icon'

const n = (v) => Number(v).toLocaleString('en-IN')
const PART = 2000 // rows sent at a time

// Superadmin: load the all-India pincode list. Only office types PO and HO are taken.
export default function Pincodes() {
  const [live, setLive] = useState(undefined)
  const [file, setFile] = useState(null) // { name, data }
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [toast, setToast] = useState(null)
  const [q, setQ] = useState('')
  const [found, setFound] = useState([])
  const input = useRef(null)

  const load = useCallback(async () => {
    const { data, error: e } = await supabase.from('pin_batches').select('file_name, row_count, uploaded_at').eq('live', true).maybeSingle()
    if (e) setError(missentErr(e)); else setLive(data || null)
  }, [])
  useEffect(() => { load() }, [load])
  useEffect(() => {
    let on = true
    const t = setTimeout(async () => {
      const { data } = q.trim().length < 2 ? { data: [] } : await supabase.rpc('pin_office_search', { p_q: q.trim() })
      if (on) setFound(data || [])
    }, 250)
    return () => { on = false; clearTimeout(t) }
  }, [q, live])

  const choose = async (f) => {
    if (!f) return
    setFile(null); setError(''); setBusy('Reading the file…')
    try { setFile({ name: f.name, data: parsePincodes(await readRows(f)) }) } catch (e) { setError(missentErr(e)) }
    setBusy('')
    if (input.current) input.current.value = ''
  }
  const call = async (fn, args) => {
    const { data, error: e } = await supabase.rpc(fn, args)
    if (e) throw e
    return data
  }
  const save = async () => {
    const { list } = file.data
    setError(''); setBusy('Saving… 0%')
    try {
      const batch = await call('pin_upload_start', { p_file: file.name })
      for (let i = 0; i < list.length; i += PART) {
        await call('pin_upload_rows', { p_batch: batch, p_rows: list.slice(i, i + PART) })
        setBusy(`Saving… ${Math.min(100, Math.round(((i + PART) / list.length) * 100))}%`)
      }
      const saved = await call('pin_upload_finish', { p_batch: batch, p_expected: list.length })
      setToast({ text: `${n(saved)} offices saved` })
      setFile(null)
      await load()
    } catch (e) { setError(`${missentErr(e)}${live ? ' The earlier list is still in use.' : ''}`) }
    setBusy('')
  }
  const d = file?.data

  return (
    <>
      <div className="page-head"><h2>Pincode List</h2></div>
      {error && <div className="error" role="alert">{error}</div>}
      <div className="card">
        <h3><Icon name="upload" size={18} />Upload pincode file</h3>
        <p className="muted small">All-India pincode CSV or Excel with officename, pincode and officetype. Only office types <b>PO</b> and <b>HO</b> are taken; BO rows are left out. A new file replaces the old list. Articles already entered do not change.</p>
        {live !== undefined && <p>{live ? <>In use: <b>{n(live.row_count)}</b> offices · {live.file_name} · uploaded {fmtTime(live.uploaded_at)}</> : <span className="bad-text">No pincode list uploaded yet. Offices cannot select a redirected office until it is.</span>}</p>}
        <input ref={input} type="file" accept=".csv,.xlsx" aria-label="Choose pincode file" disabled={!!busy} onChange={(e) => choose(e.target.files[0])} />
        {d && (
          <div className="subcard">
            <b>{file.name}</b>
            <div className="ok-text">{n(d.list.length)} offices to save: {n(d.po)} PO and {n(d.ho)} HO</div>
            <div className="muted small">{n(d.total)} rows in the file · {n(d.other)} BO rows left out{d.repeated ? ` · ${n(d.repeated)} repeated` : ''}{d.bad ? ` · ${n(d.bad)} without a proper name or pincode` : ''}</div>
            <button className="btn primary" style={{ marginTop: 10 }} disabled={!!busy} onClick={save}>Save pincode list</button>
          </div>
        )}
        {busy && <p className="muted" role="status">{busy}</p>}
      </div>
      {live && (
        <div className="card">
          <h3><Icon name="search" size={18} />Search the list</h3>
          <div className="field"><label htmlFor="pin-q">Office name or pincode</label><input id="pin-q" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          {found.length > 0 && (
            <div className="table-wrap"><table>
              <thead><tr><th>Office</th><th>Pincode</th><th>Type</th><th>Division</th><th>State</th></tr></thead>
              <tbody>{found.map((o) => <tr key={`${o.office_name}|${o.pincode}`}><td><b>{o.office_name}</b></td><td>{o.pincode}</td><td>{o.office_type}</td><td>{o.division_name}</td><td>{o.state_name}</td></tr>)}</tbody>
            </table></div>
          )}
        </div>
      )}
      <Toast msg={toast} onClose={() => setToast(null)} />
    </>
  )
}
