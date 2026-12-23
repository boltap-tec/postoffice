import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../../supabase'
import StockShell from './StockShell'
import { useLookups } from './lookups'
import { fetchAll, fmtDate, fmtNum, todayIST, errMsg } from '../../utils'
import { writeWorkbook } from '../../excel'
import Toast from '../../components/Toast'
import ImageButton from '../../components/ImageButton'
import { invoicesPdf } from './invoicePdf'
import { saveBlob } from '../../mmu/render'
import { inApp, shareFiles } from '../../share'

function Inner({ divisionId, division }) {
  const lk = useLookups(divisionId, ['items', 'offices'])
  const [f, setF] = useState({ view: 'Item_Wise', so: '', office: '', item: '', from: todayIST(-6), to: todayIST() })
  const [rows, setRows] = useState(null)
  const [busy, setBusy] = useState(false)
  const [toast, setToast] = useState(null)
  const [perPage, setPerPage] = useState(() => Number(localStorage.getItem('invoicePerPage')) || 1)
  const [skip, setSkip] = useState(() => new Set()) // invoice keys left out of print / PDF
  const [pdfBusy, setPdfBusy] = useState(false)
  useEffect(() => { localStorage.setItem('invoicePerPage', String(perPage)) }, [perPage])
  useEffect(() => { setSkip(new Set()) }, [rows])
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })

  const offices = lk.byId('offices'), items = lk.byId('items')
  const soNames = useMemo(() => [...new Set(lk.offices.map((o) => o.sub_office_name))].filter(Boolean).sort(), [lk.offices])
  const officeChoices = lk.offices.filter((o) => !f.so || o.sub_office_name === f.so)

  const submit = async (e) => {
    e?.preventDefault()
    setBusy(true)
    try {
      const data = await fetchAll(() => {
        let qb = supabase.from('stock_issues').select('*').eq('division_id', divisionId).gte('indent_date', f.from).lte('indent_date', f.to)
        if (f.item) qb = qb.eq('item_ref', f.item)
        if (f.office) qb = qb.eq('office_ref', f.office)
        return qb.order('indent_date').order('indent_no').order('id')
      })
      setRows(data.filter((r) => !f.so || offices[r.office_ref]?.sub_office_name === f.so))
    } catch (err) { setToast({ type: 'err', text: errMsg(err) }) } finally { setBusy(false) }
  }

  // One invoice per office + indent.
  const invoices = useMemo(() => {
    const m = new Map()
    for (const r of rows || []) {
      const k = `${r.office_ref}|${r.indent_date}|${r.indent_no}`
      if (!m.has(k)) m.set(k, { key: k, office: offices[r.office_ref] || {}, date: r.indent_date, no: r.indent_no, year: r.year_id, lines: [] })
      m.get(k).lines.push(r)
    }
    return [...m.values()]
  }, [rows, offices])

  const chosen = invoices.filter((v) => !skip.has(v.key))
  const pages = []
  for (let i = 0; i < chosen.length; i += perPage) pages.push(chosen.slice(i, i + perPage))
  const toggle = (k) => setSkip((s) => { const n = new Set(s); n.has(k) ? n.delete(k) : n.add(k); return n })

  const makePdf = async () => {
    if (!chosen.length) return setToast({ type: 'err', text: 'Tick at least one invoice' })
    setPdfBusy(true)
    try {
      const blob = await invoicesPdf({ invoices: chosen, items, division, perPage })
      const name = `Sale_Invoice_${f.from}_to_${f.to}.pdf`
      if (inApp()) await shareFiles([new File([blob], name, { type: 'application/pdf' })], 'Sale invoice PDF')
      else saveBlob(blob, name)
    } catch (e) { setToast({ type: 'err', text: errMsg(e) }) } finally { setPdfBusy(false) }
  }

  const byItem = useMemo(() => {
    const m = new Map()
    for (const r of rows || []) {
      if (!m.has(r.item_ref)) m.set(r.item_ref, { item: items[r.item_ref] || {}, lines: [], qty: 0 })
      const g = m.get(r.item_ref); g.lines.push(r); g.qty += Number(r.qty)
    }
    return [...m.values()]
  }, [rows, items])

  const exportXlsx = () => writeWorkbook(`Sale_Invoice_${f.from}_to_${f.to}.xlsx`, [{
    sheet: 'Sale_Invoice',
    rows: [['Indent_Date', 'Indent_No', 'Office_Name', 'Office_ID', 'Sub_Office_Name', 'Item_ID', 'Item_Name', 'Item_Description', 'Qty', 'Unit_Type', 'Remarks', 'Ack_Received'],
      ...(rows || []).map((r) => {
        const o = offices[r.office_ref] || {}, i = items[r.item_ref] || {}
        return [fmtDate(r.indent_date), r.indent_no, o.office_name, o.office_id, o.sub_office_name, i.item_code, i.name, i.description, Number(r.qty), i.unit_type, r.remarks, r.ack_received ? 'Yes' : 'No']
      })],
  }]).catch((e) => setToast({ type: 'err', text: errMsg(e) }))

  const image = () => ({
    title: 'Stock Issue Report', division: division?.name, sub: [`${fmtDate(f.from)} to ${fmtDate(f.to)}`, [f.so, offices[f.office]?.office_name, items[f.item]?.name].filter(Boolean).join(', ')],
    blocks: [
      ...(f.view === 'Office_Wise' ? [] : byItem.map((g) => ({
        title: [g.item.name, g.item.description].filter(Boolean).join(' – '), cols: ['Date', '#Indent No', 'Office', '#Qty'],
        rows: g.lines.map((r) => [fmtDate(r.indent_date), String(r.indent_no), { t: offices[r.office_ref]?.office_name, sub: offices[r.office_ref]?.sub_office_name }, fmtNum(r.qty)]),
        total: ['Total', '', '', `${fmtNum(g.qty)} ${g.item.unit_type || ''}`],
      }))),
      ...(f.view === 'Item_Wise' ? [] : [{
        title: 'Office wise', cols: ['Office', 'Date', '#Indent No', 'Items', 'Ack'],
        rows: invoices.map((v) => [{ t: v.office.office_name, sub: v.office.sub_office_name }, fmtDate(v.date), String(v.no),
          v.lines.map((l) => `${items[l.item_ref]?.name} – ${fmtNum(l.qty, 0)} ${items[l.item_ref]?.unit_type || ''}`).join(', '),
          v.lines.every((l) => l.ack_received) ? { t: 'Received', tone: 'ok' } : { t: 'Pending', tone: 'bad' }]),
      }]),
    ],
  })

  if (!lk.loaded) return <p className="muted">Loading…</p>

  return (
    <>
      <form className="card no-print" onSubmit={submit} style={{ maxWidth: 760 }}>
        <div className="field">
          <label>View_Type</label>
          <div className="seg wide">
            {['Office_Wise', 'Item_Wise', 'Both'].map((v) => <button type="button" key={v} className={f.view === v ? 'on' : ''} onClick={() => setF({ ...f, view: v })}>{v}</button>)}
          </div>
        </div>
        <div className="grid2">
          <div className="field"><label>SO_HO_Name</label>
            <select value={f.so} onChange={(e) => setF({ ...f, so: e.target.value, office: '' })}><option value="">All</option>{soNames.map((s) => <option key={s}>{s}</option>)}</select></div>
          <div className="field"><label>Office / BO_Name</label>
            <select value={f.office} onChange={set('office')}><option value="">All</option>{officeChoices.map((o) => <option key={o.id} value={o.id}>{o.office_name}</option>)}</select></div>
          <div className="field"><label>Item_Name</label>
            <select value={f.item} onChange={set('item')}><option value="">All</option>{lk.items.map((i) => <option key={i.id} value={i.id}>{i.name} – {i.description}</option>)}</select></div>
          <div />
          <div className="field"><label>From_Date *</label><input type="date" value={f.from} onChange={set('from')} required /></div>
          <div className="field"><label>To_Date *</label><input type="date" value={f.to} onChange={set('to')} required /></div>
        </div>
        <div className="row gap wrap">
          <button className="btn primary" disabled={busy}>{busy ? 'Loading…' : 'Submit'}</button>
          {rows && rows.length > 0 && (
            <>
              <button type="button" className="btn c-violet" disabled={!chosen.length} onClick={() => window.print()}>🖨 Print_Invoice ({chosen.length})</button>
              <button type="button" className="btn c-red" disabled={pdfBusy || !chosen.length} onClick={makePdf}>{pdfBusy ? 'Making PDF…' : `PDF_Invoice (${chosen.length})`}</button>
              <button type="button" className="btn c-green" onClick={exportXlsx}>Export</button>
              <ImageButton className="btn c-wa" build={image} file={`stock_issues_${f.from}_to_${f.to}`} />
            </>
          )}
        </div>
      </form>

      {rows && invoices.length > 0 && (
        <div className="card no-print" style={{ maxWidth: 760 }}>
          <div className="row between wrap gap">
            <h3 style={{ margin: 0 }}>Invoices to print / PDF</h3>
            <div className="field" style={{ margin: 0 }}>
              <label>Invoices per page</label>
              <div className="seg">
                {[1, 2, 3, 4].map((n) => <button type="button" key={n} className={perPage === n ? 'on' : ''} onClick={() => setPerPage(n)}>{n}</button>)}
              </div>
            </div>
          </div>
          <div className="row gap wrap" style={{ margin: '8px 0 6px' }}>
            <button type="button" className="btn sm" onClick={() => setSkip(new Set())}>Tick all</button>
            <button type="button" className="btn sm" onClick={() => setSkip(new Set(invoices.map((v) => v.key)))}>Clear</button>
            <span className="muted small">{chosen.length} of {invoices.length} invoices · {pages.length} page(s) of A4</span>
          </div>
          <div className="checklist">
            {invoices.map((v) => (
              <label key={v.key} className="check">
                <input type="checkbox" checked={!skip.has(v.key)} onChange={() => toggle(v.key)} />
                <span>{v.office.office_name}<span className="muted small" style={{ display: 'block' }}>Indent {v.no} · {fmtDate(v.date)}</span></span>
              </label>
            ))}
          </div>
        </div>
      )}

      {rows && (
        <div className="card no-print">
          {!rows.length ? <p className="muted">No indents for these filters.</p> : (
            <>
              {(f.view === 'Item_Wise' || f.view === 'Both') && (
                <>
                  <h3>Item wise</h3>
                  {byItem.map((g) => (
                    <div key={g.item.id} className="subcard">
                      <div className="row between"><b>{g.item.name} – {g.item.description}</b><b>{fmtNum(g.qty)} {g.item.unit_type}</b></div>
                      <div className="table-wrap" style={{ marginTop: 8 }}>
                        <table><thead><tr><th>Date</th><th className="num">Indent No</th><th>Office</th><th>Sub Office</th><th className="num">Qty</th></tr></thead>
                          <tbody>{g.lines.map((r) => <tr key={r.id}><td>{fmtDate(r.indent_date)}</td><td className="num">{r.indent_no}</td><td>{offices[r.office_ref]?.office_name}</td><td>{offices[r.office_ref]?.sub_office_name}</td><td className="num">{fmtNum(r.qty)}</td></tr>)}</tbody>
                        </table>
                      </div>
                    </div>
                  ))}
                </>
              )}
              {(f.view === 'Office_Wise' || f.view === 'Both') && (
                <>
                  <h3>Office wise</h3>
                  <div className="table-wrap">
                    <table><thead><tr><th>Office</th><th>Date</th><th className="num">Indent No</th><th>Items</th><th>Ack</th></tr></thead>
                      <tbody>{invoices.map((v) => (
                        <tr key={v.key}><td><b>{v.office.office_name}</b><div className="muted small">{v.office.sub_office_name}</div></td><td>{fmtDate(v.date)}</td><td className="num">{v.no}</td>
                          <td>{v.lines.map((l) => `${items[l.item_ref]?.name} – ${fmtNum(l.qty, 0)} ${items[l.item_ref]?.unit_type || ''}`).join(', ')}</td>
                          <td>{v.lines.every((l) => l.ack_received) ? <span className="pill ok">Received</span> : <span className="pill bad">Pending</span>}</td></tr>
                      ))}</tbody>
                    </table>
                  </div>
                </>
              )}
            </>
          )}
        </div>
      )}

      {/* Printable invoices: hidden on screen; `perPage` invoices on each A4 page. */}
      <div className={`print-only inv-per-${perPage}`}>
        {pages.map((pg, i) => (
          <div key={i} className="inv-page">
            {pg.map((v) => <Invoice key={v.key} inv={v} items={items} division={division} />)}
          </div>
        ))}
      </div>
      <Toast msg={toast} onClose={() => setToast(null)} />
    </>
  )
}

function Invoice({ inv, items, division }) {
  const o = inv.office
  const uniqueItems = [...new Set(inv.lines.map((l) => l.item_ref))].map((id) => items[id]).filter(Boolean)
  return (
    <div className="invoice">
      <div className="inv-head">
        <div className="inv-title">STOCK BRANCH – {String(division?.name || '').toUpperCase()}</div>
        <div className="inv-sub">SUPPLY INVOICE</div>
      </div>
      <div className="inv-meta">
        <div>
          <div>To,</div>
          <div><b>The {o.office_incharge_designation || 'Office In-charge'}</b></div>
          <div><b>{o.office_name}</b></div>
          {o.office_address && <div>{o.office_address}</div>}
          {o.office_pincode && <div>PIN – {o.office_pincode}</div>}
          {o.sub_office_name && o.sub_office_name !== o.office_name && <div>(A/c office: {o.sub_office_name})</div>}
        </div>
        <div className="right">
          <div>Indent No: <b>{inv.no}</b> / {inv.year}</div>
          <div>Date: <b>{fmtDate(inv.date)}</b></div>
          <div>Office ID: {o.office_id}</div>
        </div>
      </div>
      <table className="inv-table">
        <thead><tr><th>S.No</th><th>Item</th><th>Description</th><th className="num">Qty</th><th>Unit</th><th>Remarks</th></tr></thead>
        <tbody>
          {inv.lines.map((l, i) => {
            const it = items[l.item_ref] || {}
            return <tr key={l.id}><td>{i + 1}</td><td>{it.name}</td><td>{it.description}</td><td className="num">{fmtNum(l.qty, Number(l.qty) % 1 ? 2 : 0)}</td><td>{it.unit_type}</td><td>{[l.remarks, l.purchase_no].filter(Boolean).join(' · ')}</td></tr>
          })}
        </tbody>
      </table>
      {uniqueItems.some((it) => it.instructions || it.warranty_period) && (
        <div className="inv-notes">
          <b>Instructions</b>
          {uniqueItems.map((it) => (
            <div key={it.id}>
              {uniqueItems.length > 1 && <div className="inv-note-item">{it.name}</div>}
              {it.instructions.split('\n').filter((s) => s.trim()).map((s, i) => <div key={i}>{s}</div>)}
              {it.warranty_period && !/nil/i.test(it.warranty_period) && !/warranty/i.test(it.instructions) && <div>Warranty period: {it.warranty_period}</div>}
            </div>
          ))}
        </div>
      )}
      <div className="inv-sign">
        <div><div className="sign-line" />Received the above items in good condition.<br />Signature, name &amp; date of receiving officer (with office seal)</div>
        <div><div className="sign-line" />For Stock Branch<br />{division?.name}</div>
      </div>
    </div>
  )
}

export default function InvoiceReport() {
  return <StockShell title="Sale Invoice Report">{(divisionId, division) => <Inner divisionId={divisionId} division={division} />}</StockShell>
}
