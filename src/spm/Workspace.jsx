import { useMemo, useState, useSyncExternalStore } from 'react'
import { errMsg, fmtDate, fmtNum, todayIST, finYear } from '../utils'
import { writeWorkbook } from '../excel'
import { inApp, shareFiles } from '../share'
import { officeFinder, suggestCodes } from './offices'
import { halfMarginPdf, interestPdf, longBookPdf } from './pdf'
import ImportCard from './ImportCard'
import Icon from '../components/Icon'

const TABS = [
  ['files', 'Import files', 'upload'], ['hm', 'Half Margin Report', 'report'], ['pb', 'Enter arrived passbooks', 'edit'],
  ['interest', 'Interest Posting Report', 'tasks'], ['lb', 'Long Book Report', 'layers'], ['codes', 'B.O codes', 'key'],
]

export const useStore = (store) => useSyncExternalStore(store.subscribe, store.snapshot)

async function saveFile(blob, name) {
  const file = new File([blob], name, { type: blob.type })
  if (inApp()) return shareFiles([file], name)
  const a = document.createElement('a')
  a.href = URL.createObjectURL(file)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 60000)
}

// Half Margin and Interest Posting of one office. The website and the desktop tool both show this.
// saveCodes(officeId, facility, finacle) is null when it cannot be done now (tool without internet).
export default function Workspace({ store, office, canEdit, saveCodes, onToast }) {
  const version = useStore(store)
  const [tab, setTab] = useState('files')
  const find = useMemo(() => officeFinder(office), [office])
  const p = { store, office, find, canEdit, onToast, version, saveCodes, go: setTab }
  const unknown = useMemo(() => suggestCodes(office, store).length, [office, version])
  return (
    <>
      <div className="seg wrap-seg no-print" style={{ marginBottom: 14 }} role="tablist">
        {TABS.map(([k, label, icon]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
            <Icon name={icon} size={15} /> {label}{k === 'codes' && unknown > 0 && <span className="pill warn" style={{ marginLeft: 6 }}>{unknown}</span>}
          </button>
        ))}
      </div>
      {tab === 'files' && <Files {...p} />}
      {tab === 'hm' && <HalfMargin {...p} />}
      {tab === 'pb' && <Passbooks {...p} />}
      {tab === 'interest' && <Interest {...p} />}
      {tab === 'lb' && <LongBook {...p} />}
      {tab === 'codes' && <Codes {...p} />}
    </>
  )
}

function Files({ store, canEdit, onToast }) {
  const files = store.list('balfile')
  const hm = store.list('hm'), lb = store.list('lb')
  const latest = (l) => l.reduce((m, r) => (r.date > m ? r.date : m), '')
  const p = { store, canEdit, onToast }
  const drop = (f) => {
    if (!window.confirm(`Remove the ${f.key} Last Balance file (${f.rows} accounts)?`)) return
    store.remove('balfile', f.key).then(() => onToast({ text: 'Removed' }), (e) => onToast({ type: 'err', text: errMsg(e) }))
  }
  return (
    <>
      <ImportCard {...p} kind="balance" note="Accounts with name, CIF, address and balance. Import one file for each scheme; a new file replaces the older one of the same scheme.">
        {files.length > 0 && (
          <div className="table-wrap" style={{ marginTop: 12 }}>
            <table>
              <thead><tr><th>Scheme</th><th>File</th><th className="num">Accounts</th><th>Imported on</th><th></th></tr></thead>
              <tbody>{files.sort((a, b) => a.key.localeCompare(b.key)).map((f) => (
                <tr key={f.key}>
                  <td><b>{f.key}</b></td><td>{f.file}</td><td className="num">{f.rows}</td>
                  <td>{fmtDate(f.imported)}{finYear(f.imported.slice(0, 10)) !== finYear(todayIST()) && <span className="pill warn" style={{ marginLeft: 6 }}>Last year's file</span>}</td>
                  <td className="right">{canEdit && <button className="btn sm danger" onClick={() => drop(f)}>Remove</button>}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </ImportCard>
      <ImportCard {...p} kind="hfti" note="For the Half Margin Report. Transactions already saved are not added again.">
        {hm.length > 0 && <p className="small muted">{hm.length} transactions saved, latest {fmtDate(latest(hm))}</p>}
      </ImportCard>
      <ImportCard {...p} kind="longbook" note="For the Long Book Report. Transactions already saved are not added again.">
        {lb.length > 0 && <p className="small muted">{lb.length} transactions saved, latest value date {fmtDate(latest(lb))}</p>}
      </ImportCard>
    </>
  )
}

const Field = ({ label, children }) => <div className="field" style={{ margin: 0 }}><label>{label}</label>{children}</div>
const Dates = ({ v, set }) => (
  <>
    <Field label="From"><input type="date" value={v.from} max={v.to} onChange={(e) => set({ ...v, from: e.target.value })} /></Field>
    <Field label="To"><input type="date" value={v.to} min={v.from} onChange={(e) => set({ ...v, to: e.target.value })} /></Field>
  </>
)
function OfficeSelect({ office, value, onChange }) {
  return (
    <Field label="Office">
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">All offices</option>
        {[office, ...office.bos].map((o) => <option key={o.id} value={o.office_name}>{o.office_name}</option>)}
        <option value="?">Not identified</option>
      </select>
    </Field>
  )
}
const inOffice = (r, f) => !f || (f === '?' ? !r.office : r.office === f)

function Status({ value, onChange }) {
  return <div className="seg">{['All', 'Received', 'Not received'].map((s) => <button key={s} className={value === s ? 'on' : ''} onClick={() => onChange(s)}>{s}</button>)}</div>
}
const byStatus = (r, s) => s === 'All' || (s === 'Received') === !!r.received

// PDF and Excel buttons. cols: [heading, value(row)]
function Outputs({ rows, name, pdf, cols, split, setSplit, onToast }) {
  const [busy, setBusy] = useState(false)
  const run = (fn) => async () => { setBusy(true); try { await fn() } catch (e) { onToast({ type: 'err', text: errMsg(e) }) } finally { setBusy(false) } }
  return (
    <div className="row wrap gap" style={{ marginTop: 12, alignItems: 'center' }}>
      <label className="check"><input type="checkbox" checked={split} onChange={(e) => setSplit(e.target.checked)} /> Separate page for each office</label>
      <button className="btn primary" disabled={busy || !rows.length} onClick={run(async () => saveFile(await pdf(), `${name}.pdf`))}><Icon name="printer" size={16} />PDF</button>
      <button className="btn c-green" disabled={busy || !rows.length} onClick={run(() => writeWorkbook(`${name}.xlsx`, [{ sheet: 'Report', rows: [cols.map((c) => c[0]), ...rows.map((r) => cols.map((c) => c[1](r) ?? ''))] }]))}>Excel</button>
    </div>
  )
}

function Rows({ rows, cols, empty }) {
  const [max, setMax] = useState(200)
  return (
    <div className="card">
      <div className="table-wrap tall">
        <table>
          <thead><tr>{cols.map(([h, , num]) => <th key={h} className={num ? 'num' : ''}>{h}</th>)}</tr></thead>
          <tbody>
            {rows.slice(0, max).map((r) => <tr key={r.key}>{cols.map(([h, get, num]) => <td key={h} className={num ? 'num' : ''}>{get(r)}</td>)}</tr>)}
            {!rows.length && <tr><td colSpan={cols.length} className="muted center-text">{empty}</td></tr>}
          </tbody>
        </table>
      </div>
      {rows.length > max && <button className="btn sm" style={{ marginTop: 10 }} onClick={() => setMax(max + 500)}>Show more ({rows.length - max} left)</button>}
    </div>
  )
}

const monthStart = () => todayIST().slice(0, 8) + '01'
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0)

function HalfMargin({ store, office, find, onToast, version }) {
  const [d, setD] = useState({ from: monthStart(), to: todayIST() })
  const [off, setOff] = useState('')
  const [split, setSplit] = useState(true)
  const rows = useMemo(() => store.list('hm')
    .filter((r) => r.date >= d.from && r.date <= d.to)
    .map((r) => { const a = store.accounts.get(r.account); return { ...r, office: find.byFacility(r.facility), name: a?.n || '', cif: a?.c || '', address: a?.d || '' } })
    .filter((r) => inOffice(r, off))
    .sort((a, b) => cmp(a.date, b.date) || cmp(a.office, b.office) || cmp(a.trans_id, b.trans_id)), [version, find, d, off])
  const cols = [['Date', (r) => fmtDate(r.date)], ['Transaction', (r) => r.trans_id], ['Account Number', (r) => r.account], ['CIF ID', (r) => r.cif], ['Name', (r) => r.name], ['Address', (r) => r.address],
    ['Office', (r) => r.office || r.facility], ['Withdrawal', (r) => fmtNum(r.amount), true]]
  const noName = rows.filter((r) => !r.name).length
  return (
    <>
      <div className="card">
        <div className="row wrap gap" style={{ alignItems: 'flex-end' }}><Dates v={d} set={setD} /><OfficeSelect office={office} value={off} onChange={setOff} /></div>
        <p style={{ margin: '12px 0 0' }}><b>{rows.length}</b> transactions · <b>₹ {fmtNum(rows.reduce((s, r) => s + r.amount, 0))}</b>
          {noName > 0 && <span className="muted small"> · {noName} have no name: the account is not in the Last Balance files</span>}</p>
        <Outputs rows={rows} name={`Half_Margin_${d.from}_to_${d.to}`} split={split} setSplit={setSplit} onToast={onToast}
          cols={cols.map((c) => (c[0] === 'Withdrawal' ? ['Withdrawal', (r) => r.amount] : c))} pdf={() => halfMarginPdf({ office, rows, ...d, split })} />
      </div>
      <Rows rows={rows} cols={cols} empty="No transactions for these dates. Import the HFTI file first." />
    </>
  )
}

function Passbooks({ store, find, canEdit, onToast, version, go }) {
  const [q, setQ] = useState('')
  const [pick, setPick] = useState(0)
  const [date, setDate] = useState(todayIST())
  const fy = finYear(date || todayIST())
  const [busy, setBusy] = useState(false)
  const list = useMemo(() => store.list('pb').filter((r) => r.key.startsWith(fy + '|')).sort((a, b) => cmp(b.received, a.received) || cmp(b.at || '', a.at || '')), [version, fy])
  const got = useMemo(() => new Map(list.map((r) => [r.account, r.received])), [list])
  const found = useMemo(() => {
    const s = q.trim().toLowerCase()
    if (s.length < 3) return []
    const out = []
    for (const a of store.accounts.values()) if (a.a.includes(s) || a.n.toLowerCase().includes(s) || a.c.toLowerCase() === s) { out.push(a); if (out.length === 20) break }
    return out
  }, [q, version])
  const oldFile = store.list('balfile').some((f) => finYear(f.imported.slice(0, 10)) !== finYear(todayIST()))

  const add = async (a) => {
    if (busy || !a) return
    if (got.has(a.a)) return onToast({ type: 'err', text: `${a.a} was already received on ${fmtDate(got.get(a.a))}` })
    setBusy(true)
    try {
      await store.put([{ kind: 'pb', key: `${fy}|${a.a}`, data: { account: a.a, name: a.n, cif: a.c, address: a.d, scheme: a.scheme, bo: a.o, received: date, at: new Date().toISOString() } }])
      onToast({ text: `${a.a} ${a.n} saved as received` })
      setQ(''); setPick(0)
    } catch (e) { onToast({ type: 'err', text: errMsg(e) }) } finally { setBusy(false) }
  }
  const drop = async (r) => {
    if (!window.confirm(`Delete the entry of ${r.account} ${r.name}?`)) return
    try { await store.remove('pb', r.key) } catch (e) { onToast({ type: 'err', text: errMsg(e) }) }
  }
  const onKey = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setPick(Math.min(pick + 1, found.length - 1)) }
    if (e.key === 'ArrowUp') { e.preventDefault(); setPick(Math.max(pick - 1, 0)) }
    if (e.key === 'Enter') { e.preventDefault(); add(found[pick]) }
  }
  if (!store.accounts.size) return <div className="card warn">Import the Last Balance report first; the account details come from it. <button className="btn sm" onClick={() => go('files')}>Import files</button></div>
  return (
    <>
      {oldFile && <div className="card warn">A Last Balance file is from last year. Import this year's file.</div>}
      {canEdit && (
        <div className="card">
          <div className="row wrap gap" style={{ alignItems: 'flex-end' }}>
            <Field label="Received on"><input type="date" value={date} max={todayIST()} onChange={(e) => e.target.value && setDate(e.target.value)} /></Field>
            <div className="field grow" style={{ margin: 0 }}><label htmlFor="pb-q">Account number, name or CIF</label>
              <input id="pb-q" autoFocus value={q} onChange={(e) => { setQ(e.target.value); setPick(0) }} onKeyDown={onKey} placeholder="Type at least 3 letters or digits, then Enter" /></div>
          </div>
          {q.trim().length >= 3 && (
            <div className="table-wrap" style={{ marginTop: 10, maxHeight: 330 }}>
              <table>
                <thead><tr><th>Account</th><th>Name</th><th>Address</th><th>Office</th><th className="num">Balance</th><th>Last transaction</th><th></th></tr></thead>
                <tbody>
                  {found.map((a, i) => (
                    <tr key={a.a} className={`click${i === pick ? ' sel' : ''}`} onClick={() => setPick(i)}>
                      <td><b>{a.a}</b><div className="muted small">{a.scheme}</div></td><td>{a.n}<div className="muted small">CIF {a.c}</div></td><td>{a.d}</td><td>{find.byName(a.o) || a.o}</td>
                      <td className="num">{fmtNum(a.b)}</td><td>{fmtDate(a.l)}</td>
                      <td className="right nowrap">{got.has(a.a) ? <span className="pill ok">Received {fmtDate(got.get(a.a))}</span>
                        : <button className="btn sm primary" disabled={busy} onClick={(e) => { e.stopPropagation(); add(a) }}>Received</button>}</td>
                    </tr>
                  ))}
                  {!found.length && <tr><td colSpan={7} className="muted center-text">No such account in the Last Balance files</td></tr>}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
      <h3>Received in {fy.replace('_', '-')}: {list.length}</h3>
      <Rows rows={list} empty="No passbooks entered yet" cols={[['Received on', (r) => fmtDate(r.received)], ['Account Number', (r) => r.account], ['Name', (r) => r.name], ['CIF ID', (r) => r.cif], ['Scheme', (r) => r.scheme], ['Address', (r) => r.address], ['Office', (r) => find.byName(r.bo) || r.bo],
        ...(canEdit ? [['Delete', (r) => <button className="btn sm danger" onClick={() => drop(r)}>Delete</button>]] : [])]} />
    </>
  )
}

function Interest({ store, office, find, onToast, version }) {
  const now = finYear(todayIST())
  const [fy, setFy] = useState(now)
  const [off, setOff] = useState('')
  const [scheme, setScheme] = useState('')
  const [status, setStatus] = useState('All')
  const [split, setSplit] = useState(true)
  const years = [...new Set([now, ...store.list('pb').map((r) => r.key.split('|')[0])])].sort().reverse()
  const schemes = store.list('balfile').map((f) => f.key).sort()
  const all = useMemo(() => {
    const pb = new Map(store.list('pb').filter((r) => r.key.startsWith(fy + '|')).map((r) => [r.account, r]))
    const out = []
    for (const a of store.accounts.values()) { out.push({ key: a.a, account: a.a, name: a.n, cif: a.c, scheme: a.scheme, address: a.d, office: find.byName(a.o), received: pb.get(a.a)?.received || '' }); pb.delete(a.a) }
    // Received, but no longer in the newest Last Balance file (for example a closed account).
    for (const r of pb.values()) out.push({ ...r, key: r.account, office: find.byName(r.bo) })
    return out.filter((r) => inOffice(r, off) && (!scheme || r.scheme === scheme)).sort((a, b) => cmp(a.office, b.office) || cmp(a.account, b.account))
  }, [version, find, fy, off, scheme])
  const rows = useMemo(() => all.filter((r) => byStatus(r, status)), [all, status])
  const received = all.filter((r) => r.received).length
  const cols = [['Account Number', (r) => r.account], ['Name', (r) => r.name], ['CIF ID', (r) => r.cif], ['Scheme', (r) => r.scheme], ['Address', (r) => r.address], ['Office', (r) => r.office], ['Status', (r) => (r.received ? 'Received' : 'Not received')], ['Received on', (r) => fmtDate(r.received)]]
  return (
    <>
      <div className="stats">
        <div className="stat info"><div className="stat-value">{all.length}</div><div className="stat-label">Accounts</div></div>
        <div className="stat ok"><div className="stat-value">{received}</div><div className="stat-label">Received</div></div>
        <div className="stat bad"><div className="stat-value">{all.length - received}</div><div className="stat-label">Not received</div></div>
      </div>
      <div className="card">
        <div className="row wrap gap" style={{ alignItems: 'flex-end' }}>
          <Field label="Financial year"><select value={fy} onChange={(e) => setFy(e.target.value)}>{years.map((y) => <option key={y} value={y}>{y.replace('_', '-')}</option>)}</select></Field>
          <OfficeSelect office={office} value={off} onChange={setOff} />
          <Field label="Scheme"><select value={scheme} onChange={(e) => setScheme(e.target.value)}><option value="">All schemes</option>{schemes.map((s) => <option key={s}>{s}</option>)}</select></Field>
          <Status value={status} onChange={setStatus} />
        </div>
        <Outputs rows={rows} cols={cols} name={`Interest_Posting_${fy}`} split={split} setSplit={setSplit} onToast={onToast} pdf={() => interestPdf({ office, rows, all, fy, status, split })} />
      </div>
      <Rows rows={rows} cols={cols} empty="Nothing to show. Import the Last Balance report first." />
    </>
  )
}

function LongBook({ store, office, find, onToast, version }) {
  const [d, setD] = useState({ from: `${finYear(todayIST()).slice(0, 4)}-04-01`, to: todayIST() })
  const [off, setOff] = useState('')
  const [status, setStatus] = useState('All')
  const [split, setSplit] = useState(true)
  const all = useMemo(() => {
    const pb = {}
    for (const r of store.list('pb')) (pb[r.account] ||= []).push(r.received)
    return store.list('lb').filter((r) => r.date >= d.from && r.date <= d.to).map((r) => {
      const a = store.accounts.get(r.account)
      // Received means the passbook came on or after the value date of this posting.
      return { ...r, office: find.byFacility(r.facility) || (a ? find.byName(a.o) : ''), name: a?.n || '', cif: a?.c || '', address: a?.d || '', received: (pb[r.account] || []).filter((x) => x >= r.date).sort()[0] || '' }
    }).filter((r) => inOffice(r, off)).sort((a, b) => cmp(a.office, b.office) || cmp(a.date, b.date) || cmp(a.account, b.account))
  }, [version, find, d, off])
  const rows = useMemo(() => all.filter((r) => byStatus(r, status)), [all, status])
  const received = all.filter((r) => r.received).length
  const cols = [['Type', (r) => r.type], ['Account Number', (r) => r.account], ['Tran ID', (r) => r.trans_id], ['Value Date', (r) => fmtDate(r.date)], ['Credit', (r) => fmtNum(r.credit), true], ['Debit', (r) => fmtNum(r.debit), true],
    ['Office', (r) => r.office || r.facility], ['Name', (r) => r.name], ['CIF ID', (r) => r.cif], ['Address', (r) => r.address], ['Received on', (r) => (r.received ? fmtDate(r.received) : 'Not received')]]
  return (
    <>
      <div className="card">
        <div className="row wrap gap" style={{ alignItems: 'flex-end' }}><Dates v={d} set={setD} /><OfficeSelect office={office} value={off} onChange={setOff} /><Status value={status} onChange={setStatus} /></div>
        <p style={{ margin: '12px 0 0' }}>Total <b>{all.length}</b> · Received <b>{received}</b> · Not received <b>{all.length - received}</b></p>
        <Outputs rows={rows} name={`Long_Book_${d.from}_to_${d.to}`} split={split} setSplit={setSplit} onToast={onToast} pdf={() => longBookPdf({ office, rows, all, ...d, status, split })}
          cols={cols.map((c) => (c[0] === 'Credit' ? ['Credit', (r) => r.credit] : c[0] === 'Debit' ? ['Debit', (r) => r.debit] : c))} />
      </div>
      <Rows rows={rows} cols={cols} empty="No transactions for these dates. Import the Long Book first." />
    </>
  )
}

function Codes({ store, office, canEdit, saveCodes, onToast, version }) {
  const [edit, setEdit] = useState({})
  const [busy, setBusy] = useState(false)
  const unknown = useMemo(() => suggestCodes(office, store), [office, version])
  const all = [office, ...office.bos]
  const suggested = (o) => { const s = unknown.filter((u) => u.office === o.office_name); return !o.facility_id && s.length === 1 ? s[0].facility : '' }
  const val = (o, k) => edit[o.id]?.[k] ?? (o[k] || (k === 'facility_id' ? suggested(o) : ''))
  const set = (o, k) => (e) => setEdit({ ...edit, [o.id]: { ...edit[o.id], [k]: e.target.value } })
  const changed = all.filter((o) => val(o, 'facility_id').trim() !== (o.facility_id || '') || val(o, 'finacle_name').trim() !== (o.finacle_name || ''))
  const save = async () => {
    const ids = all.map((o) => val(o, 'facility_id').trim().toUpperCase()).filter(Boolean)
    const twice = ids.find((x, i) => ids.indexOf(x) !== i)
    if (twice) return onToast({ type: 'err', text: `${twice} is entered for two offices` })
    setBusy(true)
    try {
      await saveCodes(changed.map((o) => ({ id: o.id, facility: val(o, 'facility_id').trim(), finacle: val(o, 'finacle_name').trim() })))
      setEdit({}); onToast({ text: 'Saved in Office Details' })
    } catch (e) { onToast({ type: 'err', text: errMsg(e) }) } finally { setBusy(false) }
  }
  const locked = !canEdit || !saveCodes
  return (
    <div className="card">
      <h3><Icon name="key" size={18} />B.O codes</h3>
      <p className="muted small">The B.Os come from Office Details. The <b>Facility ID</b> (BO and 11 digits) tells which B.O an HFTI or Long Book transaction belongs to. The Finacle name is only needed when the bank's name for the B.O is different. Enter once; saved in Office Details.</p>
      {canEdit && !saveCodes && <div className="card warn">Connect to the internet to change these codes.</div>}
      <div className="table-wrap">
        <table>
          <thead><tr><th>Office</th><th>Type</th><th>Facility ID</th><th>Finacle name</th></tr></thead>
          <tbody>{all.map((o) => (
            <tr key={o.id}>
              <td><b>{o.office_name}</b></td><td>{o.office_type}</td>
              <td><input list="spm-fac" value={val(o, 'facility_id')} disabled={locked} onChange={set(o, 'facility_id')} maxLength={13} aria-label={`Facility ID of ${o.office_name}`} />
                {suggested(o) && edit[o.id]?.facility_id == null && <div className="small" style={{ color: 'var(--ok)' }}>Found from your files. Check and save.</div>}</td>
              <td><input value={val(o, 'finacle_name')} disabled={locked} onChange={set(o, 'finacle_name')} maxLength={120} aria-label={`Finacle name of ${o.office_name}`} /></td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      <datalist id="spm-fac">{unknown.map((u) => <option key={u.facility} value={u.facility}>{u.count} transactions</option>)}</datalist>
      {!locked && <button className="btn primary" style={{ marginTop: 12 }} disabled={busy || !changed.length} onClick={save}>{busy ? 'Saving…' : `Save${changed.length ? ` (${changed.length})` : ''}`}</button>}
      {unknown.length > 0 && <p className="small" style={{ marginTop: 12 }}>In your files but not given to any office: {unknown.map((u) => `${u.facility} (${u.count})`).join(', ')}</p>}
    </div>
  )
}

export async function saveCodesOnline(supabase, officeId, list) {
  for (const c of list) {
    const { error } = await supabase.rpc('spm_set_codes', { p_office: officeId, p_target: c.id, p_facility: c.facility, p_finacle: c.finacle })
    if (error) throw new Error(error.message)
  }
}
