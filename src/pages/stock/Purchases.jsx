import { useState } from 'react'
import StockShell from './StockShell'
import CrudTable from '../../components/CrudTable'
import { useLookups, VENDOR_TYPES } from './lookups'
import { fmtDate, fmtNum, finYear, todayIST } from '../../utils'

function Inner({ divisionId }) {
  const lk = useLookups(divisionId, ['items', 'vendors', 'accounts'])
  const [year, setYear] = useState(finYear(todayIST()))
  if (!lk.loaded) return <p className="muted">Loading…</p>
  const items = lk.byId('items'), vendors = lk.byId('vendors'), accounts = lk.byId('accounts')
  const years = [...new Set([finYear(todayIST()), ...[0, 1, 2, 3].map((i) => { const y = Number(finYear(todayIST()).slice(0, 4)) - i; return `${y}_${y + 1}` })])]

  return (
    <CrudTable table="stock_purchases" divisionId={divisionId} exportName="Stock_Purchase"
      order={[['purchase_date', false]]}
      searchKeys={['item_ref', 'vendor_ref', 'purchase_no', 'remarks', 'purchase_type']}
      filterRow={(r) => !year || r.year_id === year}
      newRow={{ purchase_date: todayIST() }}
      toolbar={(
        <select value={year} onChange={(e) => setYear(e.target.value)}>
          <option value="">All years</option>
          {years.map((y) => <option key={y}>{y}</option>)}
        </select>
      )}
      derive={(r, k) => {
        const n = { ...r }
        if (k === 'vendor_ref' && vendors[r.vendor_ref]) n.purchase_type = vendors[r.vendor_ref].vendor_type
        if (k === 'qty' || k === 'rate') n.total_amount = Math.round(Number(r.qty || 0) * Number(r.rate || 0) * 100) / 100
        return n
      }}
      columns={[
        { key: 'purchase_date', label: 'Purchase_Date', type: 'date', required: true, cellText: (r) => fmtDate(r.purchase_date) },
        { key: 'item_ref', label: 'Item', type: 'select', required: true,
          options: lk.items.map((i) => ({ value: i.id, label: `${i.name} — ${i.description} (${i.item_code})` })),
          cellText: (r) => items[r.item_ref]?.item_code || '' },
        { key: 'item_desc', label: 'Item_Description', hideInForm: true, cellText: (r) => items[r.item_ref]?.description || '' },
        { key: 'qty', label: 'Total_Purchase_Qty', type: 'number', required: true, cellText: (r) => fmtNum(r.qty) },
        { key: 'rate', label: 'Amount_Per_Qty', type: 'number', cellText: (r) => fmtNum(r.rate) },
        { key: 'total_amount', label: 'Total_Amount', type: 'number', cellText: (r) => fmtNum(r.total_amount), help: 'Auto = qty × rate (you can change it)' },
        { key: 'unit', label: 'Unit_Type', hideInForm: true, cellText: (r) => items[r.item_ref]?.unit_type || '' },
        { key: 'vendor_ref', label: 'Vendor_Name', type: 'select', options: lk.vendors.map((v) => ({ value: v.id, label: v.vendor_code })), cellText: (r) => vendors[r.vendor_ref]?.vendor_code || '' },
        { key: 'purchase_type', label: 'Purchase_Type', type: 'select', options: VENDOR_TYPES.map((v) => ({ value: v, label: v })) },
        { key: 'account_ref', label: 'Account_Code', type: 'select', options: lk.accounts.map((a) => ({ value: a.id, label: `${a.code} ${a.name}` })), cellText: (r) => accounts[r.account_ref] ? `${accounts[r.account_ref].code} ${accounts[r.account_ref].name}` : '' },
        { key: 'purchase_no', label: 'Purchase_No (GEM / bill)' },
        { key: 'remarks', label: 'Item_Remarks' },
        { key: 'year_id', label: 'Year', hideInForm: true },
      ]}
      footer={(rows) => (
        <tr className="total-row">
          <td colSpan={5}>Total ({rows.length} purchases)</td>
          <td className="num">{fmtNum(rows.reduce((a, r) => a + Number(r.total_amount), 0))}</td>
          <td colSpan={8}></td>
        </tr>
      )}
      emptyText={lk.items.length ? 'No purchases in this year.' : 'Add items first (Item Details).'}
    />
  )
}

export default function Purchases() {
  return <StockShell title="Stock Purchase">{(divisionId) => <Inner divisionId={divisionId} />}</StockShell>
}
