import { useMemo, useState } from 'react'
import { supabase } from '../../supabase'
import StockShell from './StockShell'
import { useLookups } from './lookups'
import { fetchAll, fmtDate, fmtNum, todayIST, finYearStart, errMsg } from '../../utils'
import { writeWorkbook } from '../../excel'
import Toast from '../../components/Toast'
import ImageButton from '../../components/ImageButton'

const GROUPS = { item: 'Item', vendor: 'Vendor', account: 'Account code', type: 'Purchase type' }

function Inner({ divisionId, division }) {
  const lk = useLookups(divisionId, ['items', 'vendors', 'accounts'])
  const [f, setF] = useState({ from: finYearStart(), to: todayIST(), item: '', group: 'item' })
  const [rows, setRows] = useState(null)
  const [toast, setToast] = useState(null)
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const items = lk.byId('items'), vendors = lk.byId('vendors'), accounts = lk.byId('accounts')

  const submit = async (e) => {
    e.preventDefault()
    try {
      setRows(await fetchAll(() => {
        let qb = supabase.from('stock_purchases').select('*').eq('division_id', divisionId).gte('purchase_date', f.from).lte('purchase_date', f.to)
        if (f.item) qb = qb.eq('item_ref', f.item)
        return qb.order('purchase_date').order('id')
      }))
    } catch (err) { setToast({ type: 'err', text: errMsg(err) }) }
  }

  const label = (r) => ({
    item: () => { const i = items[r.item_ref]; return i ? `${i.name} – ${i.description}` : '—' },
    vendor: () => vendors[r.vendor_ref]?.name || '—',
    account: () => accounts[r.account_ref] ? `${accounts[r.account_ref].code} ${accounts[r.account_ref].name}` : '—',
    type: () => r.purchase_type || '—',
  })[f.group]()

  const groups = useMemo(() => {
    const m = new Map()
    for (const r of rows || []) {
      const k = label(r)
      if (!m.has(k)) m.set(k, { k, n: 0, qty: 0, amt: 0 })
      const g = m.get(k); g.n++; g.qty += Number(r.qty); g.amt += Number(r.total_amount)
    }
    return [...m.values()].sort((a, b) => b.amt - a.amt)
  }, [rows, f.group, lk.loaded])
  const total = groups.reduce((a, g) => a + g.amt, 0)

  const exportXlsx = () => writeWorkbook(`Purchase_Report_${f.from}_to_${f.to}.xlsx`, [
    { sheet: 'Summary', rows: [[GROUPS[f.group], 'Purchases', 'Qty', 'Amount'], ...groups.map((g) => [g.k, g.n, g.qty, g.amt]), ['Total', '', '', total]] },
    { sheet: 'Details', rows: [['Purchase_Date', 'Item_ID', 'Item_Name', 'Item_Description', 'Qty', 'Amount_Per_Qty', 'Total_Amount', 'Vendor', 'Purchase_Type', 'Account_Code', 'Purchase_No', 'Remarks'],
      ...(rows || []).map((r) => { const i = items[r.item_ref] || {}; return [fmtDate(r.purchase_date), i.item_code, i.name, i.description, Number(r.qty), Number(r.rate), Number(r.total_amount), vendors[r.vendor_ref]?.name, r.purchase_type, accounts[r.account_ref]?.code, r.purchase_no, r.remarks] })] },
  ]).catch((e) => setToast({ type: 'err', text: errMsg(e) }))

  const image = () => ({
    title: 'Stock Purchase Report', division: division?.name, sub: [`${fmtDate(f.from)} to ${fmtDate(f.to)}`, f.item && items[f.item]?.name],
    blocks: [{ title: `${GROUPS[f.group]} wise`, cols: [GROUPS[f.group], '#Purchases', '#Qty', '#Amount'],
      rows: groups.map((g) => [g.k, g.n, fmtNum(g.qty), fmtNum(g.amt)]), total: ['Total', rows.length, '', fmtNum(total)] }],
  })

  if (!lk.loaded) return <p className="muted">Loading…</p>
  return (
    <>
      <form className="card row wrap gap" style={{ alignItems: 'flex-end' }} onSubmit={submit}>
        <div className="field" style={{ margin: 0 }}><label>From_Date</label><input type="date" value={f.from} onChange={set('from')} /></div>
        <div className="field" style={{ margin: 0 }}><label>To_Date</label><input type="date" value={f.to} onChange={set('to')} /></div>
        <div className="field" style={{ margin: 0 }}><label>Item_Name</label>
          <select value={f.item} onChange={set('item')}><option value="">All</option>{lk.items.map((i) => <option key={i.id} value={i.id}>{i.name} – {i.description}</option>)}</select></div>
        <div className="field" style={{ margin: 0 }}><label>Group by</label>
          <select value={f.group} onChange={set('group')}>{Object.entries(GROUPS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
        <button className="btn primary">Submit</button>
        {rows?.length > 0 && <button type="button" className="btn c-green" onClick={exportXlsx}>Export</button>}
        {rows?.length > 0 && <ImageButton className="btn c-wa" build={image} file={`purchase_report_${f.from}_to_${f.to}`} />}
      </form>
      {rows && (
        <div className="card">
          <h3>{fmtDate(f.from)} to {fmtDate(f.to)} — total ₹{fmtNum(total)}</h3>
          <div className="table-wrap">
            <table>
              <thead><tr><th>{GROUPS[f.group]}</th><th className="num">Purchases</th><th className="num">Qty</th><th className="num">Amount</th></tr></thead>
              <tbody>
                {groups.map((g) => <tr key={g.k}><td>{g.k}</td><td className="num">{g.n}</td><td className="num">{fmtNum(g.qty)}</td><td className="num"><b>{fmtNum(g.amt)}</b></td></tr>)}
                {!groups.length && <tr><td colSpan={4} className="muted center-text">No purchases in this period.</td></tr>}
              </tbody>
              {groups.length > 0 && <tfoot><tr className="total-row"><td>Total</td><td className="num">{rows.length}</td><td></td><td className="num">{fmtNum(total)}</td></tr></tfoot>}
            </table>
          </div>
        </div>
      )}
      <Toast msg={toast} onClose={() => setToast(null)} />
    </>
  )
}

export default function PurchaseReport() {
  return <StockShell title="Purchase Report">{(divisionId, division) => <Inner divisionId={divisionId} division={division} />}</StockShell>
}
