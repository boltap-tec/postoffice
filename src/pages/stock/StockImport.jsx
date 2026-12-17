import { useState } from 'react'
import { supabase } from '../../supabase'
import StockShell from './StockShell'
import { fetchAll, errMsg } from '../../utils'
import { readWorkbook, pick, pickNum, pickDate, norm } from '../../excel'
import { parseOfficeRows, importOffices } from '../../officeTemplate'

const SHEETS = {
  offices: ['Office_Details'], vendors: ['Vendor'], items: ['Item_Details'], accounts: ['Account_Code_Details'],
  purchases: ['Stock_Purchase'], sales: ['Stock_Sales', 'Sale_Indent'],
}
const findSheet = (book, names) => book[Object.keys(book).find((n) => names.map(norm).includes(norm(n)))] || []
const truthy = (v) => /^(yes|y|true|1|received)$/i.test(String(v || '').trim())

async function upsertAll(table, rows, onConflict) {
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await supabase.from(table).upsert(rows.slice(i, i + 500), { onConflict })
    if (error) throw new Error(`${table}: ${error.message}`)
  }
}

function itemFromRow(r, divisionId) {
  const lines = [1, 2, 3, 4, 5, 6, 7].map((n) => pick(r, `Line${n}`)).filter(Boolean)
  return {
    division_id: divisionId, item_code: pick(r, 'Item_ID'), name: pick(r, 'Item_Name') || pick(r, 'Item_ID'),
    description: pick(r, 'Item_Descriptions', 'Item_Description'), unit_type: pick(r, 'Unit_Type'),
    remarks: pick(r, 'Remarks'), category: pick(r, 'Category') || 'Other', warranty_period: pick(r, 'Warranty_Period'),
    license_renewal_period: pick(r, 'License_Renewal_Period'), instructions: lines.join('\n'),
  }
}

function Inner({ divisionId, division }) {
  const [book, setBook] = useState(null)
  const [log, setLog] = useState([])
  const [busy, setBusy] = useState(false)
  const add = (s) => setLog((l) => [...l, s])

  const onFile = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setLog([])
    try {
      const b = await readWorkbook(file)
      setBook({ name: file.name, ...Object.fromEntries(Object.entries(SHEETS).map(([k, names]) => [k, findSheet(b, names)])) })
    } catch (err) { add(`❌ ${errMsg(err)}`) }
  }

  const run = async () => {
    if (!window.confirm(`Import "${book.name}" into ${division?.name}?\n\nExisting records with the same IDs are updated; nothing is deleted.`)) return
    setBusy(true); setLog([])
    try {
      // 1. Offices (from Office_Details + any office only seen in Stock_Sales)
      const existing = new Set((await fetchAll(() => supabase.from('offices').select('office_id').eq('division_id', divisionId).order('id'))).map((o) => o.office_id))
      const fromSheet = parseOfficeRows(book.offices).offices
      const sheetIds = new Set(fromSheet.map((o) => o.office_id))
      const fromSales = parseOfficeRows(book.sales).offices.filter((o) => !sheetIds.has(o.office_id) && !existing.has(o.office_id))
      if (fromSheet.length) add(`✔ Offices: ${await importOffices(supabase, divisionId, fromSheet)} saved`)
      if (fromSales.length) add(`✔ Offices only found in sales sheet: ${await importOffices(supabase, divisionId, fromSales)} added`)

      // 2. Vendors
      const vendors = book.vendors.map((r) => ({
        division_id: divisionId, vendor_code: pick(r, 'Vendor_ID') || pick(r, 'Vendor_Name'), name: pick(r, 'Vendor_Name') || pick(r, 'Vendor_ID'),
        address: pick(r, 'Vendor_Address'), pincode: pick(r, 'Vendor_Pincode'), mobile: pick(r, 'Vendor_Mobile'), vendor_type: pick(r, 'Vendor_Type') || 'Other',
      })).filter((v) => v.vendor_code)
      await upsertAll('stock_vendors', vendors, 'division_id,vendor_code')
      add(`✔ Vendors: ${vendors.length}`)

      // 3. Items (from Item_Details, plus any item only seen in purchases/sales)
      const items = new Map(book.items.map((r) => itemFromRow(r, divisionId)).filter((i) => i.item_code).map((i) => [i.item_code, i]))
      for (const r of [...book.purchases, ...book.sales]) {
        const it = itemFromRow(r, divisionId)
        if (it.item_code && !items.has(it.item_code)) items.set(it.item_code, it)
      }
      await upsertAll('stock_items', [...items.values()], 'division_id,item_code')
      add(`✔ Items: ${items.size}`)

      // 4. Account codes (+ codes only seen in purchases)
      const accounts = new Map(book.accounts.map((r) => [pick(r, 'Account_Code'), { division_id: divisionId, code: pick(r, 'Account_Code'), name: pick(r, 'Account_Code_Name'), description: pick(r, 'Description') }]).filter(([c]) => c))
      for (const r of book.purchases) {
        const c = pick(r, 'Account_Code')
        if (c && !accounts.has(c)) accounts.set(c, { division_id: divisionId, code: c, name: pick(r, 'Account_Code_Name'), description: '' })
      }
      await upsertAll('stock_account_codes', [...accounts.values()], 'division_id,code')
      add(`✔ Account codes: ${accounts.size}`)

      // Look up the saved ids
      const [dbItems, dbVendors, dbAcc, dbOff] = await Promise.all([
        fetchAll(() => supabase.from('stock_items').select('id, item_code').eq('division_id', divisionId).order('id')),
        fetchAll(() => supabase.from('stock_vendors').select('id, vendor_code, name').eq('division_id', divisionId).order('id')),
        fetchAll(() => supabase.from('stock_account_codes').select('id, code').eq('division_id', divisionId).order('id')),
        fetchAll(() => supabase.from('offices').select('id, office_id, office_name').eq('division_id', divisionId).order('id')),
      ])
      const itemId = Object.fromEntries(dbItems.map((x) => [x.item_code, x.id]))
      const vendorId = Object.fromEntries([...dbVendors.map((x) => [norm(x.name), x.id]), ...dbVendors.map((x) => [norm(x.vendor_code), x.id])])
      const accId = Object.fromEntries(dbAcc.map((x) => [x.code, x.id]))
      const officeId = Object.fromEntries(dbOff.map((x) => [x.office_id, x.id]))
      const officeByName = Object.fromEntries(dbOff.map((x) => [norm(x.office_name), x.id]))

      // 5. Purchases
      let skipP = 0
      const purchases = book.purchases.map((r, i) => {
        const date = pickDate(r, 'Purchase_Date'), item = itemId[pick(r, 'Item_ID')]
        if (!date || !item) { skipP++; return null }
        return {
          division_id: divisionId, purchase_code: pick(r, 'Purchase_ID') || `ROW${i + 2}`, purchase_date: date, item_ref: item,
          vendor_ref: vendorId[norm(pick(r, 'Vendor_Name', 'Vendor_ID'))] || null, account_ref: accId[pick(r, 'Account_Code')] || null,
          purchase_type: pick(r, 'Purchase_Type'), qty: pickNum(r, 'Total_Purchase_Qty', 'Qty'), rate: pickNum(r, 'Amount_Per_Qty'),
          total_amount: pickNum(r, 'Total_Amount'), purchase_no: pick(r, 'Purchase_No'), remarks: pick(r, 'Item_Remarks', 'Remarks'),
        }
      }).filter(Boolean)
      await upsertAll('stock_purchases', purchases, 'division_id,purchase_code')
      add(`✔ Purchases: ${purchases.length}${skipP ? ` (${skipP} rows skipped: no date or item)` : ''}`)

      // 6. Sale indents + acknowledgement
      let skipS = 0
      const sales = book.sales.map((r, i) => {
        const date = pickDate(r, 'Indent_Date'), item = itemId[pick(r, 'Item_ID')], office = officeId[pick(r, 'Office_ID', 'Office_Apt_ID')] || officeByName[norm(pick(r, 'Office_Name'))]
        const qty = pickNum(r, 'Indent_Qty', 'Qty')
        if (!date || !item || !office || !(qty > 0)) { skipS++; return null }
        const ackDate = pickDate(r, 'Ack_Received_Date')
        return {
          division_id: divisionId, issue_code: pick(r, 'ID') || `ROW${i + 2}`, indent_date: date, indent_no: Math.round(pickNum(r, 'Indent_No')) || 1,
          office_ref: office, item_ref: item, qty, remarks: pick(r, 'Remarks', 'Item_Remarks'), purchase_no: pick(r, 'Purchase_No'),
          ack_received: truthy(pick(r, 'Ack_Received')) || Boolean(ackDate), ack_date: ackDate || null,
        }
      }).filter(Boolean)
      await upsertAll('stock_issues', sales, 'division_id,issue_code')
      add(`✔ Sale indents: ${sales.length}${skipS ? ` (${skipS} rows skipped: missing date, item, office or qty)` : ''}`)
      add('🎉 Import finished.')
    } catch (err) { add(`❌ ${errMsg(err)}`) } finally { setBusy(false) }
  }

  return (
    <div className="card" style={{ maxWidth: 760 }}>
      <h3>Import your existing stock workbook</h3>
      <p className="muted small">Upload the Excel file used today (like <b>Gayathri_Stock.xlsx</b>). Sheets read: Office_Details, Vendor, Item_Details, Account_Code_Details, Stock_Purchase, Stock_Sales. You can import again later — records with the same IDs are updated, never duplicated.</p>
      <label className="btn primary">Choose Excel file<input type="file" accept=".xlsx" hidden onChange={onFile} /></label>
      {book && (
        <div style={{ marginTop: 14 }}>
          <div className="table-wrap"><table><tbody>
            {[['Office_Details', book.offices], ['Vendor', book.vendors], ['Item_Details', book.items], ['Account_Code_Details', book.accounts], ['Stock_Purchase', book.purchases], ['Stock_Sales', book.sales]].map(([n, r]) => (
              <tr key={n}><td>{n}</td><td className="num">{r.length ? `${r.length} rows` : <span className="muted">not found</span>}</td></tr>
            ))}
          </tbody></table></div>
          <button className="btn primary" style={{ marginTop: 12 }} disabled={busy} onClick={run}>{busy ? 'Importing…' : `Import into ${division?.name}`}</button>
        </div>
      )}
      {log.length > 0 && <pre className="log">{log.join('\n')}</pre>}
    </div>
  )
}

export default function StockImport() {
  return <StockShell title="Import from Excel">{(divisionId, division) => <Inner divisionId={divisionId} division={division} />}</StockShell>
}
