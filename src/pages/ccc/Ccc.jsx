import { useEffect, useMemo, useState } from 'react'
import { Link, NavLink } from 'react-router-dom'
import { supabase } from '../../supabase'
import { useActiveDivision } from '../../hooks'
import { useCanEdit } from '../../auth'
import DivisionPicker from '../../components/DivisionPicker'
import CrudTable from '../../components/CrudTable'
import Toast from '../../components/Toast'
import { fetchAll, fmtDate, todayIST, errMsg } from '../../utils'
import { writeWorkbook } from '../../excel'
import ImageButton from '../../components/ImageButton'

// Complaints & RTI registers. Due date = receipt + 29 days (30 days counting the day of receipt).
const DUE_DAYS = 29
const REMIND_AHEAD = 7 // Reminders list: overdue, and due within this many days

const addDays = (iso, n) => {
  const d = new Date(iso + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
const daysBetween = (a, b) => Math.round((new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 86400000)

const COMPLAINT_MODES = ['Manual', 'Mail', 'Telephonic conversation', 'Social media']
const COMPLAINT_FROM = ['RO', 'Complainant', 'Verbal']
const NATURES = ['Booking issue', 'Article not delivered', 'Delay in delivery', 'Improper behaviour', 'Money order', 'Savings bank', 'PLI / RPLI', 'Others']
const RTI_FROM = ['RO', 'RTI applicant']
const BRANCHES = ['SB', 'PLI', 'Establishment', 'Accounts', 'Mails', 'Business', 'Building', 'Vigilance', 'Others']
const FORWARD_COMMON = ['Concerned branch', 'All SDHs', 'All SPMs']

// Kind-specific settings shared by the register, reports and monthly report.
const KINDS = {
  complaints: {
    table: 'ccc_complaints', title: 'Complaints', noun: 'complaint', closedKey: 'settled_on', closedLabel: 'Settled',
    who: 'complainant', groupKey: 'nature', groupLabel: 'Nature of complaint', exportName: 'Complaints',
  },
  rti: {
    table: 'ccc_rti', title: 'RTI', noun: 'RTI', closedKey: 'replied_on', closedLabel: 'Replied',
    who: 'applicant', groupKey: 'branch', groupLabel: 'Branch dealt', exportName: 'RTI',
  },
}

const VIEWS = [
  ['all', 'Register'], ['pending', 'Pending'], ['overdue', 'Pending beyond due date'], ['closed', null],
  ['reminders', 'Reminders'], ['monthly', 'Monthly report'],
]

function statusOf(r, k, today) {
  if (r[k.closedKey]) return { tone: 'ok', text: `${k.closedLabel} ${fmtDate(r[k.closedKey])}`, open: false }
  if (!r.due_date) return { tone: 'warn', text: 'Pending', open: true }
  const left = daysBetween(today, r.due_date)
  return left < 0
    ? { tone: 'bad', text: `Overdue ${-left} day${left === -1 ? '' : 's'}`, open: true, overdue: true, left }
    : { tone: 'warn', text: left === 0 ? 'Due today' : `Pending · ${left} day${left === 1 ? '' : 's'} left`, open: true, left }
}

// Complaints go only to the division's own sub divisional offices (SDHs); RTI can go to any office.
function sdhOffices(offices) {
  const names = (rows, key) => [...new Set(rows.map((o) => (o[key] || '').trim()).filter(Boolean))].sort()
  const sdo = names(offices.filter((o) => o.active !== false && (o.office_type || '').trim().toUpperCase() === 'SDO'), 'office_name')
  // No SDO rows in Office Details: use the sub division names of the offices.
  return sdo.length ? sdo : names(offices, 'sub_division')
}

function useForwardList(divisionId, kind) {
  const [offices, setOffices] = useState([])
  useEffect(() => {
    setOffices([])
    if (!divisionId) return
    let live = true
    fetchAll(() => supabase.from('offices').select('office_name, office_type, sub_division, active').eq('division_id', divisionId).order('office_name').order('id'))
      .then((rows) => live && setOffices(rows)).catch(() => {}) // the box still accepts typed text
    return () => { live = false }
  }, [divisionId])
  return useMemo(() => (kind === 'complaints'
    ? ['All SDHs', ...sdhOffices(offices)]
    : [...FORWARD_COMMON, ...new Set(offices.map((o) => o.office_name).filter(Boolean))]), [offices, kind])
}

const dateCol = (key, label, extra = {}) => ({ key, label, type: 'date', cellText: (r) => fmtDate(r[key]), ...extra })

function complaintColumns(forward, k, today) {
  return [
    dateCol('receipt_date', 'Date of receipt', { required: true }),
    { key: 'mode', label: 'Mode of complaint', type: 'combo', suggest: COMPLAINT_MODES },
    { key: 'received_from', label: 'Received from', type: 'combo', suggest: COMPLAINT_FROM },
    { key: 'ro_file_no', label: 'RO case file no' },
    { key: 'complainant', label: 'Complainant (name, place)', required: true },
    { key: 'contact_no', label: 'Contact no', render: (r) => r.contact_no && <a href={`tel:${r.contact_no}`}>{r.contact_no}</a> },
    { key: 'nature', label: 'Nature of complaint', type: 'combo', suggest: NATURES },
    { key: 'do_case_no', label: 'DO case no', help: 'Leave blank to get the next DO/ number' },
    { key: 'forwarded_to', label: 'Forwarded to', type: 'combo', suggest: forward },
    dateCol('forwarded_date', 'Forwarded date'),
    dateCol('due_date', 'Due date of reply', { help: 'Filled from date of receipt (30 days); change if needed' }),
    dateCol('reminder_on', 'Reminder sent on'),
    dateCol('sd_reply_on', 'Reply received from SD'),
    dateCol('replied_on', 'Reply to RO / complainant'),
    dateCol('settled_on', 'Complaint settled on'),
    statusColumn(k, today),
    { key: 'remarks', label: 'Remarks', type: 'textarea', hideInTable: true },
  ]
}

function rtiColumns(forward, k, today) {
  return [
    dateCol('receipt_date', 'Date of receipt', { required: true }),
    { key: 'received_from', label: 'Received from', type: 'combo', suggest: RTI_FROM },
    { key: 'ro_file_no', label: 'RO case file no' },
    { key: 'applicant', label: 'RTI applicant (name, place)', required: true },
    { key: 'branch', label: 'Branch dealt', type: 'combo', suggest: BRANCHES },
    { key: 'forwarded_to', label: 'Forwarded to', type: 'combo', suggest: forward },
    dateCol('forwarded_date', 'Forwarded date'),
    dateCol('reply_received_on', 'Reply received on'),
    dateCol('due_date', 'Due date of reply', { help: 'Filled from date of receipt (30 days); change if needed' }),
    dateCol('replied_on', 'RTI replied on'),
    statusColumn(k, today),
    { key: 'remarks', label: 'Remarks', type: 'textarea', hideInTable: true },
  ]
}

function statusColumn(k, today) {
  return {
    key: '_status', label: 'Status', hideInForm: true,
    cellText: (r) => statusOf(r, k, today).text,
    render: (r) => { const s = statusOf(r, k, today); return <span className={`pill ${s.tone} nowrap`}>{s.text}</span> },
  }
}

// Fills the due date when the date of receipt is entered or changed.
const deriveDue = (row, key) => (key === 'receipt_date' && row.receipt_date ? { ...row, due_date: addDays(row.receipt_date, DUE_DAYS) } : row)

function Register({ kind }) {
  const k = KINDS[kind]
  const ctx = useActiveDivision()
  const canEdit = useCanEdit()
  const [view, setView] = useState('all')
  const [toast, setToast] = useState(null)
  const today = todayIST()
  const forward = useForwardList(ctx.divisionId, kind)
  const columns = useMemo(() => (kind === 'rti' ? rtiColumns : complaintColumns)(forward, k, today), [kind, forward, today])

  const filters = {
    all: null,
    pending: (r) => !r[k.closedKey],
    overdue: (r) => statusOf(r, k, today).overdue,
    closed: (r) => !!r[k.closedKey],
    reminders: (r) => { const s = statusOf(r, k, today); return s.open && s.left !== undefined && s.left <= REMIND_AHEAD },
  }
  const viewLabel = (v, l) => l || (kind === 'rti' ? 'Replied RTI' : 'Settled complaints')

  const markReminder = async (r, reload) => {
    const { error } = await supabase.from(k.table).update({ reminder_on: today }).eq('id', r.id)
    if (error) return setToast({ type: 'err', text: errMsg(error) })
    setToast({ text: `Reminder date set to ${fmtDate(today)}` }); reload()
  }

  return (
    <div className="ccc-page">
      <div className="crumbs">
        <Link to="/">Home</Link><span>›</span><Link to="/ccc">Complaints &amp; RTI</Link><span>›</span><b>{k.title}</b>
      </div>
      <div className="row between wrap gap no-print" style={{ alignItems: 'flex-end', marginBottom: 12 }}>
        <DivisionPicker ctx={ctx} />
        <div className="seg">
          <NavLink to="/ccc/complaints" className={({ isActive }) => (isActive ? 'on' : '')}>Complaints</NavLink>
          <NavLink to="/ccc/rti" className={({ isActive }) => (isActive ? 'on' : '')}>RTI</NavLink>
        </div>
        {!canEdit && <span className="pill ok" title="You can see this module but not change it">View only</span>}
      </div>
      {!ctx.divisionId ? <p className="muted">{ctx.canPick ? 'Select a division.' : 'Your account has no division yet.'}</p> : (
        <>
          <div className="seg wrap-seg no-print" style={{ marginBottom: 12 }}>
            {VIEWS.filter(([v]) => kind === 'complaints' || v !== 'reminders').map(([v, l]) => (
              <button key={v} className={view === v ? 'on' : ''} onClick={() => setView(v)}>{viewLabel(v, l)}</button>
            ))}
          </div>
          <h3 className="print-only">{ctx.division?.name} — {k.title}: {viewLabel(view, VIEWS.find((x) => x[0] === view)[1])} (as on {fmtDate(today)})</h3>
          {view === 'reminders' && <p className="muted small no-print">Pending complaints that are overdue or due within {REMIND_AHEAD} days. Use “Reminder sent today” after sending the reminder.</p>}
          {view === 'monthly' ? <Monthly kind={kind} divisionId={ctx.divisionId} division={ctx.division} /> : (
            <CrudTable key={kind} table={k.table} divisionId={ctx.divisionId} columns={columns}
              order={[['receipt_date', false], ['created_at', false]]}
              searchKeys={kind === 'rti' ? ['applicant', 'ro_file_no', 'branch', 'forwarded_to', 'received_from']
                : ['complainant', 'contact_no', 'do_case_no', 'ro_file_no', 'nature', 'forwarded_to', 'mode']}
              newRow={{ receipt_date: today, due_date: addDays(today, DUE_DAYS) }} derive={deriveDue}
              filterRow={filters[view]} exportName={`${k.exportName}${view === 'all' ? '' : ' - ' + viewLabel(view, VIEWS.find((x) => x[0] === view)[1])}`}
              toolbar={<button className="btn" onClick={() => window.print()}>Print</button>}
              rowActions={view === 'reminders' ? (r, reload) => <button className="btn sm" onClick={() => markReminder(r, reload)}>Reminder sent today</button> : undefined}
              emptyText={view === 'all' ? `No ${k.noun} entries yet.` : 'Nothing in this list.'} />
          )}
        </>
      )}
      <Toast msg={toast} onClose={() => setToast(null)} />
    </div>
  )
}

function Monthly({ kind, divisionId, division }) {
  const k = KINDS[kind]
  const [month, setMonth] = useState(todayIST().slice(0, 7))
  const [rows, setRows] = useState(null)
  const [toast, setToast] = useState(null)

  useEffect(() => {
    setRows(null)
    fetchAll(() => supabase.from(k.table).select('*').eq('division_id', divisionId).order('receipt_date').order('id'))
      .then(setRows).catch((e) => setToast({ type: 'err', text: errMsg(e) }))
  }, [k.table, divisionId])

  const start = `${month}-01`
  const end = addDays(addDays(start, 32).slice(0, 8) + '01', -1)
  const closed = (r) => r[k.closedKey]
  const openAt = (r, day) => r.receipt_date <= day && (!closed(r) || closed(r) > day)

  const s = useMemo(() => {
    if (!rows) return null
    const opening = rows.filter((r) => openAt(r, addDays(start, -1)))
    const received = rows.filter((r) => r.receipt_date >= start && r.receipt_date <= end)
    const disposed = rows.filter((r) => closed(r) && closed(r) >= start && closed(r) <= end)
    const closing = rows.filter((r) => openAt(r, end))
    const overdue = closing.filter((r) => r.due_date && r.due_date < end)
    const groups = {}
    for (const [list, col] of [[opening, 'opening'], [received, 'received'], [disposed, 'disposed'], [closing, 'closing']]) {
      for (const r of list) {
        const g = (r[k.groupKey] || '').trim() || 'Not given'
        groups[g] ||= { opening: 0, received: 0, disposed: 0, closing: 0 }
        groups[g][col]++
      }
    }
    return { opening, received, disposed, closing, overdue, groups: Object.entries(groups).sort((a, b) => a[0].localeCompare(b[0])) }
  }, [rows, start, end, kind])

  const monthName = new Date(start + 'T00:00:00Z').toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })
  const doExport = () => writeWorkbook(`${k.exportName} monthly ${month}.xlsx`, [{
    sheet: 'Summary',
    rows: [
      [`${division?.name || ''} — ${k.title} monthly report, ${monthName}`], [],
      [k.groupLabel, 'Opening pending', 'Received', k.closedLabel, 'Closing pending'],
      ...s.groups.map(([g, c]) => [g, c.opening, c.received, c.disposed, c.closing]),
      ['Total', s.opening.length, s.received.length, s.disposed.length, s.closing.length],
      [], ['Pending beyond due date at month end', s.overdue.length],
    ],
  }, {
    sheet: 'Received',
    rows: [['Date of receipt', kind === 'rti' ? 'RTI applicant' : 'Complainant', k.groupLabel, 'Forwarded to', 'Due date', k.closedLabel],
      ...s.received.map((r) => [fmtDate(r.receipt_date), r[k.who], r[k.groupKey], r.forwarded_to, fmtDate(r.due_date), fmtDate(closed(r))])],
  }]).catch((e) => setToast({ type: 'err', text: errMsg(e) }))

  // Figures only: names of complainants and RTI applicants are kept out of the image.
  const image = () => ({
    title: `${k.title} Monthly Report`, division: division?.name, sub: monthName,
    blocks: [
      { stats: [['Opening pending', s.opening.length], ['Received', s.received.length], [k.closedLabel, s.disposed.length, 'ok'], ['Closing pending', s.closing.length, 'warn'], ['Beyond due date', s.overdue.length, 'bad']] },
      { title: `${k.groupLabel} wise`, empty: 'Nothing for this month', cols: [k.groupLabel, '#Opening pending', '#Received', `#${k.closedLabel}`, '#Closing pending'],
        rows: s.groups.map(([g, c]) => [g, c.opening, c.received, c.disposed, c.closing]), total: s.groups.length ? ['Total', s.opening.length, s.received.length, s.disposed.length, s.closing.length] : null },
    ],
  })

  return (
    <div className="card">
      <div className="row wrap gap no-print" style={{ alignItems: 'flex-end' }}>
        <div className="field" style={{ margin: 0 }}>
          <label>Month</label>
          <input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} />
        </div>
        <button className="btn c-green" onClick={doExport} disabled={!s}>Export</button>
        <ImageButton className="btn c-wa" build={image} file={`${k.exportName}_monthly_${month}`} disabled={!s} />
        <button className="btn" onClick={() => window.print()}>Print</button>
      </div>
      <h3 style={{ marginTop: 12 }}>{k.title} — {monthName}</h3>
      {!s ? <p className="muted">Loading…</p> : (
        <>
          <div className="stats">
            <div className="stat"><div className="stat-label">Opening pending</div><div className="stat-value">{s.opening.length}</div><div className="stat-hint">as on {fmtDate(start)}</div></div>
            <div className="stat"><div className="stat-label">Received</div><div className="stat-value">{s.received.length}</div></div>
            <div className="stat ok"><div className="stat-label">{k.closedLabel}</div><div className="stat-value">{s.disposed.length}</div></div>
            <div className="stat"><div className="stat-label">Closing pending</div><div className="stat-value">{s.closing.length}</div><div className="stat-hint">as on {fmtDate(end)}</div></div>
            <div className="stat bad"><div className="stat-label">Beyond due date</div><div className="stat-value">{s.overdue.length}</div><div className="stat-hint">of closing pending</div></div>
          </div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>{k.groupLabel}</th><th className="num">Opening pending</th><th className="num">Received</th><th className="num">{k.closedLabel}</th><th className="num">Closing pending</th></tr></thead>
              <tbody>
                {s.groups.map(([g, c]) => (
                  <tr key={g}><td>{g}</td><td className="num">{c.opening}</td><td className="num">{c.received}</td><td className="num">{c.disposed}</td><td className="num">{c.closing}</td></tr>
                ))}
                {!s.groups.length && <tr><td colSpan={5} className="muted center-text">Nothing for this month.</td></tr>}
              </tbody>
              {s.groups.length > 0 && (
                <tfoot><tr><th>Total</th><th className="num">{s.opening.length}</th><th className="num">{s.received.length}</th><th className="num">{s.disposed.length}</th><th className="num">{s.closing.length}</th></tr></tfoot>
              )}
            </table>
          </div>
          {s.received.length > 0 && (
            <>
              <div className="section-title" style={{ marginTop: 16 }}>Received in {monthName}</div>
              <div className="table-wrap">
                <table>
                  <thead><tr><th>#</th><th>Date of receipt</th>{kind === 'complaints' && <th>DO case no</th>}<th>{kind === 'rti' ? 'RTI applicant' : 'Complainant'}</th><th>{k.groupLabel}</th><th>Forwarded to</th><th>Due date</th><th>{k.closedLabel}</th></tr></thead>
                  <tbody>
                    {s.received.map((r, i) => (
                      <tr key={r.id}><td>{i + 1}</td><td>{fmtDate(r.receipt_date)}</td>{kind === 'complaints' && <td>{r.do_case_no}</td>}<td>{r[k.who]}</td><td>{r[k.groupKey]}</td><td>{r.forwarded_to}</td><td>{fmtDate(r.due_date)}</td><td>{fmtDate(closed(r))}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </>
      )}
      <Toast msg={toast} onClose={() => setToast(null)} />
    </div>
  )
}

export const Complaints = () => <Register kind="complaints" />
export const Rti = () => <Register kind="rti" />
