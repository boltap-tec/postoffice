import { Fragment, useEffect, useState } from 'react'
import { supabase } from '../../supabase'
import StockShell from './StockShell'
import { useLookups } from './lookups'
import { fetchAll, fmtDate, fmtNum, todayIST, errMsg } from '../../utils'
import { writeWorkbook } from '../../excel'
import Toast from '../../components/Toast'
import ImageButton from '../../components/ImageButton'

function Inner({ divisionId, division }) {
  const [rows, setRows] = useState(null)
  const [open, setOpen] = useState(null)
  const [toast, setToast] = useState(null)

  useEffect(() => {
    fetchAll(() => supabase.from('stock_balance').select('*').eq('division_id', divisionId).order('name').order('item_ref'))
      .then(setRows).catch((e) => setToast({ type: 'err', text: errMsg(e) }))
  }, [divisionId])

  if (!rows) return <p className="muted">Loading…</p>
  const avail = rows.filter((r) => Number(r.available_qty) > 0)
  const notAvail = rows.filter((r) => Number(r.available_qty) <= 0)
  const value = rows.reduce((a, r) => a + Number(r.purchased_amount), 0)

  const doExport = () => writeWorkbook('Main_Stock.xlsx', [{
    sheet: 'Main_Stock',
    rows: [['Item_Name', 'Total_Available_Qty', 'Item_ID', 'Total_Purchased_Qty', 'Total_Issued_Qty', 'Total_Amount_Purchased', 'Item_Description', 'Item_Remarks', 'Unit_Type', 'Status'],
      ...[...avail, ...notAvail].map((r) => [r.name, Number(r.available_qty), r.item_code, Number(r.purchased_qty), Number(r.issued_qty), Number(r.purchased_amount), r.description, r.remarks, r.unit_type, Number(r.available_qty) > 0 ? 'Available' : 'Not_Available'])],
  }]).catch((e) => setToast({ type: 'err', text: errMsg(e) }))

  const image = () => ({
    title: 'Main Stock', division: division?.name, sub: `As on ${fmtDate(todayIST())}`,
    blocks: [
      { stats: [['Items available', avail.length, 'ok'], ['Not available', notAvail.length, 'bad']] },
      { title: 'Stock position', cols: ['Item', '#Purchased', '#Issued', '#Available', 'Unit'],
        rows: [['Available', avail], ['Not available', notAvail]].filter(([, l]) => l.length).flatMap(([name, l]) => [{ group: `${name} (${l.length})` },
          ...l.map((r) => [{ t: r.name, sub: r.description }, fmtNum(r.purchased_qty), fmtNum(r.issued_qty), { t: fmtNum(r.available_qty), tone: Number(r.available_qty) > 0 ? 'ok' : 'bad' }, r.unit_type])]) },
    ],
  })

  const section = (title, list) => (
    <>
      <tr className="group-row"><td colSpan={8}>{title} ({list.length})</td></tr>
      {list.map((r) => (
        <Fragment key={r.item_ref}>
          <tr className="click" onClick={() => setOpen(open === r.item_ref ? null : r.item_ref)}>
            <td><b>{r.name}</b></td>
            <td className={`num ${Number(r.available_qty) < 0 ? 'bad-text' : ''}`}><b>{fmtNum(r.available_qty)}</b></td>
            <td>{r.item_code}</td>
            <td className="num">{fmtNum(r.purchased_qty)}</td><td className="num">{fmtNum(r.issued_qty)}</td>
            <td className="num">{fmtNum(r.purchased_amount)}</td>
            <td>{r.description}</td><td>{r.unit_type}</td>
          </tr>
          {open === r.item_ref && <tr><td colSpan={8}><Movements itemRef={r.item_ref} divisionId={divisionId} /></td></tr>}
        </Fragment>
      ))}
    </>
  )

  return (
    <>
      <div className="stats">
        <div className="stat ok"><div className="stat-value">{avail.length}</div><div className="stat-label">Items available</div></div>
        <div className="stat bad"><div className="stat-value">{notAvail.length}</div><div className="stat-label">Not available</div></div>
        <div className="stat"><div className="stat-value">₹{fmtNum(value, 0)}</div><div className="stat-label">Total purchased value</div></div>
      </div>
      <div className="card">
        <div className="row between wrap gap"><p className="muted small" style={{ margin: 0 }}>Available = purchased − issued. Tap an item to see its purchases and issues.</p><div className="row gap"><ImageButton build={image} file="main_stock" disabled={!rows.length} /><button className="btn sm c-green" onClick={doExport}>Export</button></div></div>
        <div className="table-wrap" style={{ marginTop: 10, maxHeight: '70vh' }}>
          <table>
            <thead><tr><th>Item_Name</th><th className="num">Total_Available_Qty</th><th>Item_ID</th><th className="num">Purchased</th><th className="num">Issued</th><th className="num">Total_Amount_Purchased</th><th>Item_Description</th><th>Unit_Type</th></tr></thead>
            <tbody>
              {section('Available', avail)}
              {section('Not_Available', notAvail)}
            </tbody>
          </table>
        </div>
      </div>
      <Toast msg={toast} onClose={() => setToast(null)} />
    </>
  )
}

function Movements({ itemRef, divisionId }) {
  const lk = useLookups(divisionId, ['offices', 'vendors'])
  const [data, setData] = useState(null)
  useEffect(() => {
    Promise.all([
      fetchAll(() => supabase.from('stock_purchases').select('purchase_date, qty, total_amount, vendor_ref, purchase_no').eq('item_ref', itemRef).order('purchase_date').order('id')),
      fetchAll(() => supabase.from('stock_issues').select('indent_date, qty, office_ref, indent_no').eq('item_ref', itemRef).order('indent_date').order('id')),
    ]).then(([p, s]) => setData([
      ...p.map((x) => ({ date: x.purchase_date, inQty: Number(x.qty), text: `Purchase${x.purchase_no ? ` ${x.purchase_no}` : ''}`, vendor: x.vendor_ref })),
      ...s.map((x) => ({ date: x.indent_date, outQty: Number(x.qty), office: x.office_ref, text: `Indent ${x.indent_no}` })),
    ].sort((a, b) => a.date.localeCompare(b.date))))
  }, [itemRef])
  if (!data || !lk.loaded) return <p className="muted small">Loading…</p>
  const offices = lk.byId('offices'), vendors = lk.byId('vendors')
  let bal = 0
  return (
    <div className="table-wrap" style={{ maxHeight: 320, background: '#fafbfc' }}>
      <table>
        <thead><tr><th>Date</th><th>Entry</th><th>Vendor / Office</th><th className="num">In</th><th className="num">Out</th><th className="num">Balance</th></tr></thead>
        <tbody>
          {data.map((m, i) => {
            bal += (m.inQty || 0) - (m.outQty || 0)
            return (
              <tr key={i}>
                <td>{fmtDate(m.date)}</td><td>{m.text}</td>
                <td>{m.vendor ? vendors[m.vendor]?.name : offices[m.office]?.office_name}</td>
                <td className="num ok-text">{m.inQty ? fmtNum(m.inQty) : ''}</td><td className="num bad-text">{m.outQty ? fmtNum(m.outQty) : ''}</td>
                <td className="num"><b>{fmtNum(bal)}</b></td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

export default function MainStock() {
  return <StockShell title="Main Stock">{(divisionId, division) => <Inner divisionId={divisionId} division={division} />}</StockShell>
}
