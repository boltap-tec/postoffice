import { useState } from 'react'
import { errMsg, fmtNum, fmtDate } from '../utils'
import { FILES, readSheet, detect, parseHfti, parseBalance, parseLongBook } from './files'
import Icon from '../components/Icon'

const PARSE = { hfti: parseHfti, balance: parseBalance, longbook: parseLongBook }
const LABEL = { date: 'Date', trans_id: 'Transaction ID', account: 'Account number', type: 'Type', remark: 'Remark / particulars', amount: 'Amount', name: 'Customer name', cif: 'CIF ID', address: 'Address', balance: 'Balance', last_date: 'Last transaction date', bo_name: 'B.O name', scheme: 'Scheme code', credit: 'Credit', debit: 'Debit' }
const SCHEMES = ['SB', 'SBGEN', 'SBBIS', 'RD', 'TD', 'MIS', 'SCSS', 'PPF', 'SSA', 'NSC', 'KVP', 'MSSC']

// One bank file: choose it, check the columns found, save it.
export default function ImportCard({ kind, store, note, canEdit, onToast, children }) {
  const def = FILES[kind]
  const [scheme, setScheme] = useState('')
  const [file, setFile] = useState(null) // { name, rows, header, map }
  const [busy, setBusy] = useState(false)
  const fail = (e) => onToast({ type: 'err', text: errMsg(e) })

  const choose = async (e) => {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f) return
    setBusy(true)
    try {
      const rows = await readSheet(f)
      setFile({ name: f.name, rows, ...detect(rows, kind) })
    } catch (err) { fail(err) } finally { setBusy(false) }
  }

  const missing = file ? def.must.filter((k) => file.map[k] == null || file.map[k] < 0) : []
  const parsed = file && !missing.length ? PARSE[kind](file.rows, file) : null
  const width = file ? Math.max(...file.rows.slice(0, 130).map((r) => r.length)) : 0
  const headings = file ? Array.from({ length: width }, (_, i) => (file.header >= 0 && file.rows[file.header][i]) || `Column ${i + 1}`) : []

  const save = async () => {
    setBusy(true)
    try {
      if (kind === 'balance') {
        await store.saveBalance(scheme, file.name, parsed.records)
        onToast({ text: `${parsed.records.length} ${scheme} accounts saved` })
      } else {
        const added = await store.addNew(kind === 'hfti' ? 'hm' : 'lb', parsed.records)
        onToast({ text: `${added} new transactions saved${added < parsed.records.length ? `, ${parsed.records.length - added} were already there` : ''}` })
      }
      setFile(null)
    } catch (e) { fail(e) } finally { setBusy(false) }
  }

  return (
    <div className="card">
      <h3><Icon name="upload" size={18} />{def.title}</h3>
      <p className="muted small">{note}</p>
      {canEdit && !file && (
        <div className="row wrap gap" style={{ alignItems: 'flex-end' }}>
          {kind === 'balance' && (
            <div className="field" style={{ margin: 0 }}>
              <label htmlFor="spm-scheme">Scheme *</label>
              <select id="spm-scheme" value={scheme} onChange={(e) => setScheme(e.target.value)}>
                <option value="">Select…</option>
                {SCHEMES.map((s) => <option key={s}>{s}</option>)}
              </select>
            </div>
          )}
          <label className={`btn primary${busy || (kind === 'balance' && !scheme) ? ' disabled' : ''}`} style={busy || (kind === 'balance' && !scheme) ? { opacity: 0.55, pointerEvents: 'none' } : undefined}>
            {busy ? 'Reading…' : 'Choose file'}
            <input type="file" accept=".xlsx,.xls,.csv,.htm,.html" hidden disabled={busy || (kind === 'balance' && !scheme)} onChange={choose} />
          </label>
        </div>
      )}
      {file && (
        <>
          <p><b>{file.name}</b>{kind === 'balance' && ` · ${scheme}`}</p>
          {missing.length > 0 && <div className="error">Choose the column for: {missing.map((k) => LABEL[k]).join(', ')}</div>}
          <details open={missing.length > 0}>
            <summary className="small">Columns found in the file</summary>
            <div className="grid4" style={{ marginTop: 8 }}>
              {Object.keys(def.cols).map((k) => (
                <div className="field" key={k} style={{ margin: 0 }}>
                  <label>{LABEL[k]}{def.must.includes(k) ? ' *' : ''}</label>
                  <select value={file.map[k] ?? -1} onChange={(e) => setFile({ ...file, map: { ...file.map, [k]: Number(e.target.value) } })}>
                    <option value={-1}>Not in the file</option>
                    {headings.map((h, i) => <option key={i} value={i}>{h}</option>)}
                  </select>
                </div>
              ))}
            </div>
          </details>
          {parsed && (
            <>
              <p className="small" style={{ marginTop: 10 }}>
                <b>{parsed.records.length}</b> {kind === 'balance' ? 'accounts' : 'transactions'} ready to save
                {parsed.repeated > 0 && ` · ${parsed.repeated} repeated rows left out`}
                {parsed.errors.length > 0 && <span style={{ color: 'var(--bad)' }}> · {parsed.errors.length} rows cannot be read</span>}
              </p>
              {parsed.errors.length > 0 && <details><summary className="small">Rows that cannot be read</summary><ul className="small">{parsed.errors.slice(0, 50).map((x) => <li key={x}>{x}</li>)}</ul></details>}
              <div className="table-wrap" style={{ maxHeight: 220 }}>
                <table>
                  <thead><tr>{kind === 'balance' ? <><th>Account</th><th>Name</th><th>CIF</th><th>B.O</th><th className="num">Balance</th></> : <><th>Date</th><th>Transaction</th><th>Account</th><th>Facility ID</th><th className="num">Amount</th></>}</tr></thead>
                  <tbody>{parsed.records.slice(0, 5).map(({ key, data: d }) => (
                    <tr key={key}>{kind === 'balance'
                      ? <><td>{d.a}</td><td>{d.n}</td><td>{d.c}</td><td>{d.o}</td><td className="num">{fmtNum(d.b)}</td></>
                      : <><td>{fmtDate(d.date)}</td><td>{d.trans_id}</td><td>{d.account}</td><td>{d.facility}</td><td className="num">{fmtNum(d.amount ?? (d.credit || d.debit))}</td></>}</tr>
                  ))}</tbody>
                </table>
              </div>
            </>
          )}
          <div className="row gap" style={{ marginTop: 10 }}>
            <button className="btn primary" disabled={busy || !parsed?.records.length} onClick={save}>{busy ? 'Saving…' : 'Save'}</button>
            <button className="btn" disabled={busy} onClick={() => setFile(null)}>Cancel</button>
          </div>
        </>
      )}
      {children}
    </div>
  )
}
