import { useEffect, useMemo, useState, useCallback } from 'react'
import { supabase } from '../../supabase'
import StockShell from './StockShell'
import { useCanEdit } from '../../auth'
import { useLookups } from './lookups'
import { fetchAll, fmtDate, fmtNum, todayIST, finYearStart, errMsg } from '../../utils'
import { writeWorkbook } from '../../excel'
import Toast from '../../components/Toast'
import ImageButton from '../../components/ImageButton'

function Inner({ divisionId, division }) {
  const canEdit = useCanEdit()
  const lk = useLookups(divisionId, ['items', 'offices'])
  const [show, setShow] = useState('pending')
  const [from, setFrom] = useState(finYearStart())
  const [to, setTo] = useState(todayIST())
  const [q, setQ] = useState('')
  const [rows, setRows] = useState(null)
  const [marking, setMarking] = useState(null)
  const [toast, setToast] = useState(null)
  const fail = (e) => setToast({ type: 'err', text: errMsg(e) })

  const load = useCallback(async () => {
    try {
      setRows(await fetchAll(() => {
        let qb = supabase.from('stock_issues').select('id, indent_date, indent_no, office_ref, item_ref, qty, ack_received, ack_date')
          .eq('division_id', divisionId).gte('indent_date', from).lte('indent_date', to)
        if (show === 'pending') qb = qb.eq('ack_received', false)
        if (show === 'received') qb = qb.eq('ack_received', true)
        return qb.order('indent_date', { ascending: false }).order('id')
      }))
    } catch (e) { fail(e) }
  }, [divisionId, show, from, to])
  useEffect(() => { load() }, [load])

  const offices = lk.byId('offices'), items = lk.byId('items')

  // One row per office + indent (date, no).
  const groups = useMemo(() => {
    const m = new Map()
    for (const r of rows || []) {
      const k = `${r.office_ref}|${r.indent_date}|${r.indent_no}`
      if (!m.has(k)) m.set(k, { key: k, office_ref: r.office_ref, indent_date: r.indent_date, indent_no: r.indent_no, lines: [] })
      m.get(k).lines.push(r)
    }
    return [...m.values()].filter((g) => !q || `${offices[g.office_ref]?.office_name} ${offices[g.office_ref]?.sub_office_name}`.toLowerCase().includes(q.toLowerCase()))
  }, [rows, q, offices])

  // How many indents are pending per office (like Ack_not_Rec).
  const pendingPerOffice = useMemo(() => {
    const c = {}
    for (const g of groups) if (g.lines.some((l) => !l.ack_received)) c[g.office_ref] = (c[g.office_ref] || 0) + 1
    return c
  }, [groups])

  const setAck = async (ids, received, date) => {
    const { error } = await supabase.from('stock_issues').update({ ack_received: received, ack_date: received ? date : null }).in('id', ids)
    if (error) return fail(error)
    setMarking(null); setToast({ text: received ? 'Marked as received' : 'Marked as not received' }); load()
  }

  const doExport = () => writeWorkbook('Acknowledgement_Status.xlsx', [{
    sheet: 'Acknowledgement_Status',
    rows: [['Ack_not_Rec (indents)', 'Office_Name', 'Indent_Date', 'Indent_No', 'Sub_Office_Name', 'Items', 'Ack_Status', 'Ack_Received_Date'],
      ...groups.map((g) => {
        const o = offices[g.office_ref] || {}
        const pend = g.lines.some((l) => !l.ack_received)
        return [pendingPerOffice[g.office_ref] || 0, o.office_name, fmtDate(g.indent_date), g.indent_no, o.sub_office_name,
          g.lines.map((l) => `${items[l.item_ref]?.name} ${fmtNum(l.qty, 0)}`).join(', '),
          pend ? `${pendingPerOffice[g.office_ref]} Ack_Not_Received for ${o.office_name}` : 'Received',
          pend ? '' : fmtDate(g.lines[0].ack_date)]
      })],
  }]).catch(fail)

  const image = () => ({
    title: { pending: 'Acknowledgement Not Received', received: 'Acknowledgement Received', all: 'Acknowledgement Status' }[show], division: division?.name,
    sub: [`Stock indents ${fmtDate(from)} to ${fmtDate(to)}`, q.trim() && `Search: ${q.trim()}`],
    blocks: [{ title: `Indents (${groups.length})`, cols: ['Office', 'Date', '#Indent No', 'Items', 'Status'],
      rows: groups.map((g) => {
        const o = offices[g.office_ref] || {}
        return [{ t: o.office_name, sub: o.sub_office_name }, fmtDate(g.indent_date), String(g.indent_no), g.lines.map((l) => `${items[l.item_ref]?.name} – ${fmtNum(l.qty, 0)}`).join(', '),
          g.lines.some((l) => !l.ack_received) ? { t: 'Not received', tone: 'bad' } : { t: 'Received', sub: fmtDate(g.lines[0].ack_date), tone: 'ok' }]
      }) }],
  })

  if (!lk.loaded) return <p className="muted">Loading…</p>
  const pendingOffices = Object.keys(pendingPerOffice).length

  return (
    <>
      <div className="stats">
        <div className="stat bad"><div className="stat-value">{groups.filter((g) => g.lines.some((l) => !l.ack_received)).length}</div><div className="stat-label">Indents not acknowledged</div></div>
        <div className="stat bad"><div className="stat-value">{pendingOffices}</div><div className="stat-label">Offices pending</div></div>
      </div>
      <div className="card row wrap gap" style={{ alignItems: 'flex-end' }}>
        <div className="seg">
          {[['pending', 'Not received'], ['received', 'Received'], ['all', 'All']].map(([k, l]) => (
            <button key={k} className={show === k ? 'on' : ''} onClick={() => setShow(k)}>{l}</button>
          ))}
        </div>
        <div className="field" style={{ margin: 0 }}><label>Indents from</label><input type="date" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} /></div>
        <div className="field" style={{ margin: 0 }}><label>To</label><input type="date" value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} /></div>
        <input className="grow" placeholder="Search office / S.O" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="btn c-green" onClick={doExport}>Export</button>
        <ImageButton className="btn c-wa" build={image} file={`acknowledgement_${show}_${from}_to_${to}`} disabled={!groups.length} />
      </div>
      <div className="card">
        <div className="table-wrap" style={{ maxHeight: '68vh' }}>
          {!rows ? <p className="muted center-text">Loading…</p> : (
            <table>
              <thead><tr><th className="num">Ack_not_Rec</th><th>Office_Name</th><th>Indent_Date</th><th className="num">Indent_No</th><th>Sub_Office_Name</th><th>Items</th><th>Ack_Status</th>{canEdit && <th></th>}</tr></thead>
              <tbody>
                {groups.map((g) => {
                  const o = offices[g.office_ref] || {}
                  const pend = g.lines.some((l) => !l.ack_received)
                  return (
                    <tr key={g.key}>
                      <td className="num bad-text">{pend ? pendingPerOffice[g.office_ref] : ''}</td>
                      <td><b>{o.office_name}</b></td><td>{fmtDate(g.indent_date)}</td><td className="num">{g.indent_no}</td><td>{o.sub_office_name}</td>
                      <td>{g.lines.map((l) => `${items[l.item_ref]?.name} – ${fmtNum(l.qty, 0)} ${items[l.item_ref]?.unit_type || ''}`).join(', ')}</td>
                      <td>{pend ? <span className="pill bad">Not received</span> : <span className="pill ok">Received {fmtDate(g.lines[0].ack_date)}</span>}</td>
                      {canEdit && <td className="right nowrap">
                        {pend
                          ? <button className="btn sm primary" onClick={() => setMarking(g)}>Mark received</button>
                          : <button className="btn sm" onClick={() => setAck(g.lines.map((l) => l.id), false)}>Undo</button>}
                      </td>}
                    </tr>
                  )
                })}
                {!groups.length && <tr><td colSpan={8} className="muted center-text">{show === 'pending' ? 'All acknowledgements received 🎉' : 'Nothing to show.'}</td></tr>}
              </tbody>
            </table>
          )}
        </div>
      </div>
      {marking && <MarkModal group={marking} office={offices[marking.office_ref]} onClose={() => setMarking(null)} onSave={(d) => setAck(marking.lines.map((l) => l.id), true, d)} />}
      <Toast msg={toast} onClose={() => setToast(null)} />
    </>
  )
}

function MarkModal({ group, office, onClose, onSave }) {
  const [d, setD] = useState(todayIST())
  return (
    <div className="modal-bg" onClick={onClose}>
      <form className="card modal" onClick={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); onSave(d) }}>
        <h3>Acknowledgement received</h3>
        <p className="muted">{office?.office_name} · Indent {group.indent_no} of {fmtDate(group.indent_date)}</p>
        <div className="field"><label>Ack_Received_Date</label><input type="date" value={d} max={todayIST()} onChange={(e) => setD(e.target.value)} /></div>
        <div className="row gap"><button className="btn primary">Save</button><button type="button" className="btn" onClick={onClose}>Cancel</button></div>
      </form>
    </div>
  )
}

export default function AckStatus() {
  return <StockShell title="Acknowledgement Status">{(divisionId, division) => <Inner divisionId={divisionId} division={division} />}</StockShell>
}
