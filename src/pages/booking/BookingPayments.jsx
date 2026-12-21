import { useMemo, useRef, useState } from 'react'
import { downloadCSV, errMsg, fmtNum, todayIST } from '../../utils'
import { Stat } from '../../components/AadharPerf'
import Icon from '../../components/Icon'
import ImageButton from '../../components/ImageButton'
import { datesFromName } from '../../booking'
import { readPaymentFile, groupBy, totalOf, pct } from '../../payments'
import { BookingHead } from './parts'
import { drawPaymentSheet } from './paymentSheet'

const n = (v) => Number(v).toLocaleString('en-IN')
const rs = (v) => `₹${n(Math.round(v))}`
const share = (r) => (pct(r) == null ? '—' : pct(r).toFixed(2))
const dots = (iso) => iso.split('-').reverse().join('.')
const VIEWS = [['division', 'Digital payment report'], ['sub', 'Sub division wise'], ['cash', 'Offices taking cash'], ['office', 'All offices'], ['modes', 'All payment modes']]
const KIND = { cash: 'Cash', qr: 'Digital', sbi: 'Digital', other: 'Not counted' }

export default function BookingPayments() {
  const [date, setDate] = useState('')
  const [file, setFile] = useState(null) // { name, data } or { name, error }; kept only while this page is open
  const [view, setView] = useState('division')
  const request = useRef(0)

  const choose = async (f) => {
    if (!f) return
    const id = ++request.current
    let next
    try { next = { name: f.name, data: await readPaymentFile(f) } } catch (e) { next = { name: f.name, error: errMsg(e) } }
    if (id !== request.current) return
    setFile(next)
    const found = datesFromName(f.name)
    if (found.from && found.from === found.to && found.from <= todayIST()) setDate((d) => d || found.from)
  }
  const data = file?.data
  const ready = data && date

  return (
    <>
      <BookingHead sub="Cash against digital payments at the counter, to bring cash transactions down" chips={[data && groupBy(data.rows, 'division').map((d) => d.name).join(', '), date && dots(date)]} />
      <div className="card no-print">
        <h3><Icon name="upload" size={18} />Booking Paymentwise Report</h3>
        <div className="row wrap gap booking-dates">
          <div className="field">
            <label htmlFor="pay-date">Report date</label>
            <input id="pay-date" type="date" value={date} max={todayIST()} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="pay-file">File (CSV or Excel)</label>
            <input id="pay-file" type="file" accept=".csv,.xlsx" onChange={(e) => { choose(e.target.files[0]); e.target.value = '' }} />
          </div>
        </div>
        {file && <p className="small booking-file">Showing <b>{file.name}</b>{data && ` · ${n(data.rows.length)} offices`}</p>}
        <p className="muted small">The file is only read on this screen. Nothing is saved, so the reports clear when you leave the page.</p>
      </div>
      {file?.error && <div className="error">{file.error}</div>}
      {data && !date && <div className="error warn">Select the report date to see the reports.</div>}
      {data?.mismatch && <div className="error warn">The Summary line of this file does not match the total of its offices. The reports use the office figures; download the file again if it looks incomplete.</div>}
      {ready && <Reports data={data} date={date} view={view} onView={setView} />}
    </>
  )
}

function Reports({ data, date, view, onView }) {
  const { rows, total, modes } = data
  const r = useMemo(() => {
    const used = rows.filter((o) => o.total)
    return {
      divisions: groupBy(rows, 'division'),
      subs: groupBy(rows, 'sub'),
      office: [...used].sort((a, b) => pct(a) - pct(b) || b.cash - a.cash || a.name.localeCompare(b.name)),
      cash: used.filter((o) => o.cash).sort((a, b) => b.cash - a.cash || b.cashAmt - a.cashAmt),
      unused: rows.length - used.length,
    }
  }, [rows])

  const title = `Details of Digital Payment dt ${dots(date)}`
  const label = VIEWS.find(([k]) => k === view)[1]
  const name = `digital_payment_${view}_${date}`
  const list = { division: r.divisions, sub: r.subs, cash: r.cash, office: r.office }[view]
  const sheet = [...r.divisions, ...(r.divisions.length > 1 ? [{ ...total, name: 'Total', bold: true }] : [])]
  const usedModes = modes.filter((m) => m.count || m.amount)
  const byOffice = view === 'office' || view === 'cash'

  const image = () => {
    if (view === 'division') {
      return { draw: () => drawPaymentSheet(title, sheet.map((d) => Object.assign([d.name, n(d.cash), n(d.qr), n(d.sbi), n(d.total), share(d)], { bold: d.bold }))) }
    }
    const base = { title, division: r.divisions.map((d) => `${d.name} Division`).join(', '), sub: label }
    if (view === 'modes') {
      return { ...base, blocks: [{ cols: ['Payment mode', '#Count', '#Amount', 'Counted as'], rows: usedModes.map((m) => [m.name, m.count, rs(m.amount), KIND[m.kind]]) }] }
    }
    const t = totalOf(list)
    const line = (o) => [{ t: o.cash, tone: o.cash ? 'bad' : 'ok' }, o.qr, o.sbi, o.total, share(o), rs(o.cashAmt), rs(o.digitalAmt)]
    return { ...base, foot: '% digital = (QR Scan + SBIPOS) out of (Cash + QR Scan + SBIPOS).', blocks: [{
      cols: [byOffice ? 'Office' : 'Sub division', '#Cash', '#QR Scan', '#SBIPOS', '#Total', '#% digital', '#Cash ₹', '#Digital ₹'], empty: 'No office took cash',
      rows: list.map((o) => [byOffice ? { t: o.name, sub: o.sub } : o.name, ...line(o)]),
      total: list.length > 1 ? ['Total', ...line(t).map((c) => c?.t ?? c)] : null,
    }] }
  }
  const exportCsv = () => downloadCSV(`${name}.csv`, view === 'modes'
    ? usedModes.map((m) => ({ 'Payment mode': m.name, Count: m.count, Amount: m.amount, 'Counted as': KIND[m.kind] }))
    : (view === 'division' ? sheet : list).map((o) => ({
      ...(byOffice ? { 'Office ID': o.id, 'Office Name': o.name, 'Sub Division': o.sub } : { [view === 'sub' ? 'Sub Division' : 'Division Name']: o.name }),
      'Cash (Cnt)': o.cash, 'QR Scan (Cnt)': o.qr, 'SBIPOS (Cnt)': o.sbi, 'Total Transaction': o.total, '% of Digital Transaction': pct(o) == null ? '' : share(o),
      'Cash (Amt)': o.cashAmt, 'Digital (Amt)': o.digitalAmt,
    })))

  return (
    <>
      <div className="stats booking-stats">
        <Stat icon="rupee" tone="bad" label="Cash transactions" value={total.cash} hint={rs(total.cashAmt)} />
        <Stat icon="check" tone="ok" label="Digital transactions" value={total.digital} hint={rs(total.digitalAmt)} />
        <Stat icon="chart" tone="info" label="Digital share" value={pct(total) == null ? 0 : Number(share(total))} suffix="%" hint={`of ${n(total.total)} transactions`} />
        <Stat icon="alert" tone="warn" label="Offices taking cash" value={r.cash.length} hint={`of ${r.office.length} offices with cash or digital`} />
      </div>
      <div className="card">
        <div className="row between wrap gap no-print">
          <div className="seg wrap-seg small-seg">
            {VIEWS.map(([k, l]) => <button key={k} type="button" className={view === k ? 'on' : ''} aria-pressed={view === k} onClick={() => onView(k)}>{l}</button>)}
          </div>
          <div className="row wrap gap">
            <ImageButton key={view} build={image} file={name} />
            <button className="btn sm c-green" onClick={exportCsv} disabled={view === 'modes' ? !usedModes.length : !list.length}>Export CSV</button>
          </div>
        </div>
        <div className="table-wrap" style={{ marginTop: 12 }}>
          {view === 'division' && <Sheet title={title} rows={sheet} />}
          {view === 'modes' && <Modes modes={usedModes} />}
          {(view === 'sub' || byOffice) && <Lines rows={list} byOffice={byOffice} />}
        </div>
        <p className="muted small">
          {view === 'modes' ? 'Modes marked "Not counted" are left out of the total and the digital share.'
            : '% digital = (QR Scan + SBIPOS) out of (Cash + QR Scan + SBIPOS). SBIPOS adds up all the SBIPOS and SBIEPAY columns. Stamps, franking, contract and other modes are not counted.'}
          {view === 'office' && r.unused > 0 && ` ${r.unused} office${r.unused === 1 ? '' : 's'} with neither cash nor digital payments not listed.`}
        </p>
      </div>
    </>
  )
}

// Same layout as the division's own report.
function Sheet({ title, rows }) {
  return (
    <table className="pay-sheet">
      <thead>
        <tr><th colSpan={6} className="pay-title">{title}</th></tr>
        <tr><th>Division Name</th><th>Cash (Cnt)</th><th>QR Scan (Cnt)</th><th>SBIPOS (Cnt)</th><th>Total Transaction</th><th>% of Digital Transaction</th></tr>
      </thead>
      <tbody>
        {rows.map((d) => (
          <tr key={d.name} className={d.bold ? 'pay-total' : ''}>
            <td>{d.name}</td><td className="num">{n(d.cash)}</td><td className="num">{n(d.qr)}</td><td className="num">{n(d.sbi)}</td><td className="num">{n(d.total)}</td><td className="num">{share(d)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function Lines({ rows, byOffice }) {
  const cells = (o) => (
    <>
      <td className={`num ${o.cash ? 'bad-text' : ''}`}>{n(o.cash)}</td><td className="num">{n(o.qr)}</td><td className="num">{n(o.sbi)}</td><td className="num">{n(o.total)}</td>
      <td className="num"><b>{share(o)}</b></td><td className="num">{fmtNum(o.cashAmt)}</td><td className="num">{fmtNum(o.digitalAmt)}</td>
    </>
  )
  return (
    <table>
      <thead><tr><th>#</th><th>{byOffice ? 'Office' : 'Sub division'}</th>{!byOffice && <th className="num">Offices taking cash</th>}<th className="num">Cash</th><th className="num">QR Scan</th><th className="num">SBIPOS</th><th className="num">Total</th><th className="num">% digital</th><th className="num">Cash ₹</th><th className="num">Digital ₹</th></tr></thead>
      <tbody>
        {rows.map((o, i) => (
          <tr key={o.id || o.name}>
            <td>{i + 1}</td><td><b>{o.name}</b>{byOffice && <div className="muted small">{o.sub}</div>}</td>
            {!byOffice && <td className="num">{o.cashOffices} / {o.offices}</td>}{cells(o)}
          </tr>
        ))}
        {!rows.length && <tr><td colSpan={9} className="ok-text center-text">No office took cash.</td></tr>}
      </tbody>
      {rows.length > 1 && (
        <tfoot><tr className="total-row"><td /><td>Total</td>{!byOffice && <td className="num">{rows.reduce((a, o) => a + o.cashOffices, 0)} / {rows.reduce((a, o) => a + o.offices, 0)}</td>}{cells(totalOf(rows))}</tr></tfoot>
      )}
    </table>
  )
}

function Modes({ modes }) {
  return (
    <table>
      <thead><tr><th>Payment mode</th><th className="num">Count</th><th className="num">Amount ₹</th><th>Counted as</th></tr></thead>
      <tbody>
        {modes.map((m) => (
          <tr key={m.name}><td><b>{m.name}</b></td><td className="num">{n(m.count)}</td><td className="num">{fmtNum(m.amount)}</td>
            <td>{m.kind === 'other' ? <span className="muted">{KIND.other}</span> : <span className={`pill ${m.kind === 'cash' ? 'bad' : 'ok'}`}>{KIND[m.kind]}</span>}</td></tr>
        ))}
        {!modes.length && <tr><td colSpan={4} className="muted center-text">No payments in this file.</td></tr>}
      </tbody>
    </table>
  )
}
