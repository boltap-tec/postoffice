import { useEffect, useState } from 'react'
import { supabase } from '../../supabase'
import { fetchAll, errMsg, fmtDate, fmtTime } from '../../utils'
import CrudTable from '../../components/CrudTable'
import ImageButton from '../../components/ImageButton'
import ItShell from './ItShell'
import { useCanEdit } from '../../auth'
import { useIt, okPill, KIT_OPTS, WORKING_OPTS, NSP_OPTS, STATUS_KINDS, KIND_PILL } from './data'

const opts = (xs) => xs.map((v) => ({ value: v, label: v.replace(/_/g, ' ') }))

// Office pick list: names from Office Details plus any older name already used in the table.
function useOfficeOptions(divisionId, table) {
  const it = useIt(divisionId, ['offices'])
  const [used, setUsed] = useState(null)
  useEffect(() => {
    fetchAll(() => supabase.from(table).select('office_name').eq('division_id', divisionId).order('office_name'))
      .then((rows) => setUsed(rows.map((r) => r.office_name))).catch(() => setUsed([]))
  }, [divisionId, table])
  const names = [...new Set([...it.offices.filter((o) => o.active !== false).map((o) => o.office_name), ...(used || []).filter(Boolean)])]
    .sort((a, b) => a.localeCompare(b))
  return { loaded: it.loaded && used !== null, options: names.map((n) => ({ value: n, label: n })) }
}
const officeCol = (options, extra = {}) => ({ key: 'office_name', label: 'Office', type: 'select', options, required: true, ...extra })

export function Requirements() {
  return (
    <ItShell title="Office requirements">
      {(divisionId, division) => <ReqInner divisionId={divisionId} division={division} />}
    </ItShell>
  )
}
function ReqInner({ divisionId, division }) {
  const { loaded, options } = useOfficeOptions(divisionId, 'it_requirements')
  const [show, setShow] = useState('Pending')
  if (!loaded) return <p className="muted">Loading…</p>
  return (
    <CrudTable table="it_requirements" divisionId={divisionId} exportName="Requirements" image={{ title: 'Office Requirements', division: division?.name }} order={[['created_at', false]]}
      searchKeys={['office_name', 'requirement']} newRow={{ status: 'Pending' }}
      filterRow={(r) => !show || r.status === show}
      toolbar={<select value={show} onChange={(e) => setShow(e.target.value)} aria-label="Show"><option value="Pending">Pending</option><option value="Completed">Completed</option><option value="">All</option></select>}
      columns={[
        officeCol(options),
        { key: 'requirement', label: 'Requirement', type: 'textarea', required: true },
        { key: 'status', label: 'Status', type: 'select', options: opts(['Pending', 'Completed']), render: (r) => <span className={`pill ${r.status === 'Completed' ? 'ok' : 'warn'}`}>{r.status}</span> },
        { key: 'created_at', label: 'Added', hideInForm: true, cellText: (r) => fmtDate(r.created_at) },
      ]} />
  )
}

export function Tasks() {
  return <ItShell title="Work to be done">{(divisionId, division) => <TasksInner divisionId={divisionId} division={division} />}</ItShell>
}
function TasksInner({ divisionId, division }) {
  const { loaded, options } = useOfficeOptions(divisionId, 'it_tasks')
  const [show, setShow] = useState('Not_Completed')
  if (!loaded) return <p className="muted">Loading…</p>
  return (
    <CrudTable table="it_tasks" divisionId={divisionId} exportName="Work_To_be_Done" image={{ title: 'Work To Be Done', division: division?.name }} order={[['task_date', false]]}
      searchKeys={['office_name', 'purpose', 'remarks']} newRow={{ status: 'Not_Completed', task_date: new Date().toISOString().slice(0, 10) }}
      filterRow={(r) => !show || r.status === show}
      derive={(r, k) => (k === 'status' && r.status === 'Completed' && !r.completed_date ? { ...r, completed_date: new Date().toISOString().slice(0, 10) } : r)}
      toolbar={<select value={show} onChange={(e) => setShow(e.target.value)} aria-label="Show"><option value="Not_Completed">To do</option><option value="Completed">Completed</option><option value="">All</option></select>}
      columns={[
        { key: 'task_date', label: 'Date', type: 'date', required: true, cellText: (r) => fmtDate(r.task_date) },
        officeCol(options, { required: false }),
        { key: 'purpose', label: 'Purpose', required: true },
        { key: 'status', label: 'Status', type: 'select', options: opts(['Not_Completed', 'Completed']), render: (r) => <span className={`pill ${r.status === 'Completed' ? 'ok' : 'warn'}`}>{r.status.replace(/_/g, ' ')}</span> },
        { key: 'remarks', label: 'Remarks' },
        { key: 'steps_done', label: 'Steps done', type: 'textarea', hideInTable: true },
        { key: 'completed_date', label: 'Completed on', type: 'date', cellText: (r) => fmtDate(r.completed_date) },
      ]} />
  )
}

export function Issues() {
  return <ItShell title="Technical issues">{(divisionId, division) => <IssuesInner divisionId={divisionId} division={division} />}</ItShell>
}
function IssuesInner({ divisionId, division }) {
  const [show, setShow] = useState('Open')
  const wa = (m) => { const d = String(m || '').replace(/\D/g, '').slice(-10); return d.length === 10 ? `https://wa.me/91${d}` : null }
  return (
    <>
      <p className="muted small">Issues reported by offices on the Google Form. Import new responses from Master setup › Import, or add one here.</p>
      <CrudTable table="it_issues" divisionId={divisionId} exportName="Technical_Issues" image={{ title: 'Technical Issues', division: division?.name }} order={[['reported_at', false]]}
        searchKeys={['office_name', 'description', 'facility_id', 'mobile']} newRow={{ status: 'Open' }}
        filterRow={(r) => !show || r.status === show}
        toolbar={<select value={show} onChange={(e) => setShow(e.target.value)} aria-label="Show"><option value="Open">Open</option><option value="Resolved">Resolved</option><option value="">All</option></select>}
        columns={[
          { key: 'reported_at', label: 'Reported', hideInForm: true, cellText: (r) => fmtTime(r.reported_at) },
          { key: 'office_name', label: 'Office (HO/SO/BO)', required: true },
          { key: 'account_office', label: 'Account SO/HO (for BO)', hideInTable: true },
          { key: 'description', label: 'Issue', type: 'textarea', required: true, render: (r) => <span className="clip">{r.description}</span> },
          { key: 'facility_id', label: 'Facility ID' },
          { key: 'profit_centre', label: 'Profit centre', hideInTable: true },
          { key: 'mobile', label: 'Mobile / WhatsApp', noImage: true, render: (r) => (wa(r.mobile) ? <a href={wa(r.mobile)} target="_blank" rel="noreferrer">{r.mobile}</a> : r.mobile) },
          { key: 'status', label: 'Status', type: 'select', options: opts(['Open', 'Resolved']), render: (r) => <span className={`pill ${r.status === 'Resolved' ? 'ok' : 'warn'}`}>{r.status}</span> },
          { key: 'action_taken', label: 'Action taken', type: 'textarea', hideInTable: true },
        ]} />
    </>
  )
}

const PARTS = [['camera', 'Camera'], ['iris', 'Iris'], ['printer', 'Printer'], ['link_4g', '4G']]
export function AadhaarKits() {
  return <ItShell title="Aadhaar kit status">{(divisionId, division) => <KitsInner divisionId={divisionId} division={division} />}</ItShell>
}
function KitsInner({ divisionId, division }) {
  const { loaded, options } = useOfficeOptions(divisionId, 'it_aadhaar_kits')
  const [rows, setRows] = useState([])
  const [v, setV] = useState(0)
  useEffect(() => {
    fetchAll(() => supabase.from('it_aadhaar_kits').select('*').eq('division_id', divisionId).order('office_name')).then(setRows).catch(() => setRows([]))
  }, [divisionId, v])
  if (!loaded) return <p className="muted">Loading…</p>
  const faulty = rows.filter((r) => [r.working_status, ...PARTS.map(([k]) => r[k])].includes('Not_Working'))
  return (
    <>
      <div className="stats">
        <div className="stat info"><div className="stat-label">Stations</div><div className="stat-value">{rows.length}</div></div>
        <div className="stat ok"><div className="stat-label">All working</div><div className="stat-value">{rows.length - faulty.length}</div></div>
        <div className="stat bad"><div className="stat-label">With a fault</div><div className="stat-value">{faulty.length}</div></div>
      </div>
      {faulty.length > 0 && (
        <>
          <div className="section-title">Stations with a fault</div>
          <div className="it-kits" style={{ marginBottom: 16 }}>
            {faulty.map((r) => (
              <div key={r.id} className="it-kit tone-amber-v" style={{ '--tone': 'var(--bad)' }}>
                <b>{r.office_name}</b> <span className="muted small">{r.station}</span>
                <div className="it-kit-parts">
                  {okPill(r.working_status)}
                  {PARTS.map(([k, l]) => <span key={k} className={`pill ${r[k] === 'Not_Working' ? 'bad' : 'ok'}`}>{l}</span>)}
                </div>
                {r.remarks && <div className="small" style={{ marginTop: 4 }}>{r.remarks}</div>}
              </div>
            ))}
          </div>
        </>
      )}
      <CrudTable table="it_aadhaar_kits" divisionId={divisionId} exportName="Aadhaar_Kit_Status" image={{ title: 'Aadhaar Kit Status', division: division?.name }} order={[['office_name']]}
        searchKeys={['office_name', 'station', 'remarks']} onChanged={() => setV(v + 1)}
        newRow={{ working_status: 'Working', camera: 'Working', iris: 'Working', printer: 'Working', link_4g: 'Working' }}
        columns={[
          officeCol(options),
          { key: 'station', label: 'Aadhaar station' },
          { key: 'working_status', label: 'Kit', type: 'select', options: opts(KIT_OPTS), render: (r) => okPill(r.working_status) },
          ...PARTS.map(([k, l]) => ({ key: k, label: l, type: 'select', options: opts(WORKING_OPTS), render: (r) => okPill(r[k]) })),
          { key: 'remarks', label: 'Remarks' },
          { key: 'updated_at', label: 'Updated', hideInForm: true, cellText: (r) => fmtTime(r.updated_at) },
        ]} />
    </>
  )
}

export function Network() {
  return <ItShell title="Network status">{(divisionId, division) => <NetInner divisionId={divisionId} division={division} />}</ItShell>
}
function NetInner({ divisionId, division }) {
  const { loaded, options } = useOfficeOptions(divisionId, 'it_network')
  const [show, setShow] = useState('')
  if (!loaded) return <p className="muted">Loading…</p>
  return (
    <CrudTable table="it_network" divisionId={divisionId} exportName="Network_Status" image={{ title: 'Network Status', division: division?.name }} order={[['office_name']]}
      searchKeys={['office_name', 'facility_id', 'weg_code', 'nsp1_contact_person']}
      newRow={{ network_condition: 'Working', nsp1_status: 'Working', nsp2_status: 'Not_Available' }}
      filterRow={(r) => !show || r.network_condition === show}
      toolbar={<select value={show} onChange={(e) => setShow(e.target.value)} aria-label="Show"><option value="">All offices</option><option value="Not_Working">Network down</option><option value="Working">Working</option></select>}
      columns={[
        officeCol(options),
        { key: 'facility_id', label: 'Facility ID' },
        { key: 'weg_code', label: 'WEG code', hideInTable: true },
        { key: 'network_condition', label: 'Network', type: 'select', options: opts(WORKING_OPTS), render: (r) => okPill(r.network_condition) },
        { key: 'nsp1_status', label: 'NSP1', type: 'select', options: opts(NSP_OPTS), render: (r) => okPill(r.nsp1_status) },
        { key: 'nsp2_status', label: 'NSP2', type: 'select', options: opts(NSP_OPTS), render: (r) => okPill(r.nsp2_status) },
        { key: 'nsp2_type', label: 'NSP2 type', type: 'select', options: opts(['RF', 'Dongle']) },
        { key: 'nsp1_contact_person', label: 'NSP1 contact', noImage: true },
        { key: 'nsp1_contact_no', label: 'Contact no', noImage: true, render: (r) => (r.nsp1_contact_no ? <a href={`tel:${r.nsp1_contact_no}`}>{r.nsp1_contact_no}</a> : '') },
        { key: 'remarks', label: 'Remarks' },
      ]} />
  )
}

export function Categories() {
  return (
    <ItShell title="Product categories">
      {(divisionId) => <CatInner divisionId={divisionId} />}
    </ItShell>
  )
}
function CatInner({ divisionId }) {
  const it = useIt(divisionId, ['assets'])
  const n = {}
  it.assets.forEach((a) => { n[a.category] = (n[a.category] || 0) + 1 })
  return (
    <CrudTable table="it_categories" divisionId={divisionId} exportName="Product_Category" order={[['name']]} searchKeys={['name']}
      columns={[
        { key: 'name', label: 'Category', required: true, help: 'CPU, Monitor, Printer, UPS…' },
        { key: 'count', label: 'Assets', type: 'number', hideInForm: true, cellText: (r) => (it.loaded ? n[r.name] || 0 : '…') },
      ]} />
  )
}

export function Statuses() {
  return (
    <ItShell title="Status list">
      {(divisionId) => (
        <>
          <p className="muted small">The working-status values offered on assets. <b>Condition</b> decides where an asset is counted on the dashboard (working, faulty, in stock…).</p>
          <CrudTable table="it_statuses" divisionId={divisionId} exportName="Status" order={[['name']]} searchKeys={['name']} newRow={{ kind: 'working' }}
            columns={[
              { key: 'name', label: 'Working status', required: true },
              { key: 'kind', label: 'Condition', type: 'select', required: true, options: STATUS_KINDS.map(([value, label]) => ({ value, label })),
                render: (r) => <span className={`pill ${KIND_PILL[r.kind]}`}>{STATUS_KINDS.find(([k]) => k === r.kind)?.[1]}</span> },
            ]} />
        </>
      )}
    </ItShell>
  )
}

export function UpdateTracker() {
  return <ItShell title="Update tracker">{(divisionId, division) => <TrackerInner divisionId={divisionId} division={division} />}</ItShell>
}
function TrackerInner({ divisionId, division }) {
  const canEdit = useCanEdit()
  const it = useIt(divisionId, ['offices', 'assets'])
  const [marks, setMarks] = useState(null)
  const [err, setErr] = useState(null)
  const [v, setV] = useState(0)
  useEffect(() => {
    fetchAll(() => supabase.from('it_office_updates').select('*').eq('division_id', divisionId).order('office_name')).then(setMarks).catch((e) => setErr(errMsg(e)))
  }, [divisionId, v])
  if (!it.loaded || !marks) return <p className="muted">{err || 'Loading…'}</p>

  const today = new Date().toISOString().slice(0, 10)
  const latest = {}
  const bump = (name, d) => { if (name && d && (!latest[name] || d > latest[name])) latest[name] = d }
  marks.forEach((m) => bump(m.office_name, m.last_updated))
  // Offices that hold equipment (stock rooms and archive excluded) plus any office already tracked.
  const officeName = Object.fromEntries(it.offices.map((o) => [o.id, o.office_name]))
  const holding = it.assets.filter((a) => a.office_ref).map((a) => officeName[a.office_ref])
  const names = [...new Set([...holding, ...Object.keys(latest)])].filter(Boolean)
  const list = names.map((n) => ({ n, d: latest[n] || null, days: latest[n] ? Math.floor((Date.parse(today) - Date.parse(latest[n])) / 86400000) : null }))
    .sort((a, b) => (b.days ?? 1e9) - (a.days ?? 1e9))

  const mark = async (name) => {
    const { error } = await supabase.from('it_office_updates').upsert({ division_id: divisionId, office_name: name, last_updated: today })
    if (error) return setErr(errMsg(error))
    setV(v + 1)
  }
  return (
    <div className="card">
      <h3>When each office last updated its inventory</h3>
      <p className="muted small">Oldest first. An office counts as updated when one of its assets is added, edited, transferred or has its status changed here, or when you mark it checked.</p>
      <div className="row gap" style={{ marginBottom: 10 }}>
        <ImageButton file="inventory_update_tracker" disabled={!list.length} build={() => ({
          title: 'Inventory Update Tracker', division: division?.name, sub: `As on ${fmtDate(today)}`,
          blocks: [{ title: 'Last updated, oldest first', cols: ['Office', 'Last updated', '#Days'],
            rows: list.map((r) => [r.n, r.d ? fmtDate(r.d) : { t: 'Never', tone: 'bad' }, r.days === null ? '—' : { t: r.days, tone: r.days > 30 ? 'bad' : r.days > 14 ? 'warn' : 'ok' }]) }],
        })} />
      </div>
      {err && <div className="error">{err}</div>}
      <div className="table-wrap" style={{ maxHeight: '66vh' }}>
        <table>
          <thead><tr><th>Office</th><th>Last updated</th><th className="num">Days</th><th></th></tr></thead>
          <tbody>
            {list.map((r) => (
              <tr key={r.n}>
                <td>{r.n}</td>
                <td>{r.d ? fmtDate(r.d) : <span className="muted">never</span>}</td>
                <td className="num">{r.days === null ? '—' : <span className={`pill ${r.days > 30 ? 'bad' : r.days > 14 ? 'warn' : 'ok'}`}>{r.days}</span>}</td>
                <td className="right">{canEdit && <button className="btn sm" onClick={() => mark(r.n)} disabled={r.days === 0}>Mark checked today</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
