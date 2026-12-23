import { useEffect, useMemo, useState, useCallback } from 'react'
import { supabase } from '../../supabase'
import StockShell from './StockShell'
import { useCanEdit } from '../../auth'
import { useLookups } from './lookups'
import { fetchAll, fmtDate, fmtNum, todayIST, finYear, finYearStart, errMsg } from '../../utils'
import { writeWorkbook } from '../../excel'
import Toast from '../../components/Toast'

function Inner({ divisionId }) {
  const canEdit = useCanEdit()
  const lk = useLookups(divisionId, ['items', 'offices'])
  const [from, setFrom] = useState(finYearStart())
  const [to, setTo] = useState(todayIST())
  const [item, setItem] = useState('')
  const [q, setQ] = useState('')
  const [rows, setRows] = useState(null)
  const [balance, setBalance] = useState({})
  const [mode, setMode] = useState(null)
  const [editing, setEditing] = useState(null)
  const [toast, setToast] = useState(null)
  const fail = (e) => setToast({ type: 'err', text: errMsg(e) })

  const load = useCallback(async () => {
    try {
      const [r, b] = await Promise.all([
        fetchAll(() => supabase.from('stock_issues').select('*').eq('division_id', divisionId)
          .gte('indent_date', from).lte('indent_date', to).order('indent_date', { ascending: false }).order('indent_no', { ascending: false }).order('id')),
        fetchAll(() => supabase.from('stock_balance').select('item_ref, available_qty').eq('division_id', divisionId).order('item_ref')),
      ])
      setRows(r)
      setBalance(Object.fromEntries(b.map((x) => [x.item_ref, Number(x.available_qty)])))
    } catch (e) { fail(e) }
  }, [divisionId, from, to])
  useEffect(() => { load() }, [load])

  const items = lk.byId('items'), offices = lk.byId('offices')
  const shown = (rows || []).filter((r) => (!item || r.item_ref === item) &&
    (!q || `${offices[r.office_ref]?.office_name} ${offices[r.office_ref]?.office_id} ${offices[r.office_ref]?.sub_office_name} ${r.indent_no}`.toLowerCase().includes(q.toLowerCase())))
  const totals = useMemo(() => {
    const t = {}
    for (const r of shown) t[r.item_ref] = (t[r.item_ref] || 0) + Number(r.qty)
    return Object.entries(t).sort((a, b) => b[1] - a[1])
  }, [shown])

  const remove = async (r) => {
    if (!window.confirm('Delete this indent line? The stock goes back to Main Stock.')) return
    const { error } = await supabase.from('stock_issues').delete().eq('id', r.id)
    if (error) return fail(error)
    load()
  }

  const doExport = () => writeWorkbook('Sale_Indent.xlsx', [{
    sheet: 'Sale_Indent',
    rows: [['Indent_Date', 'Year_ID', 'Indent_No', 'Office_Name', 'Office_ID', 'Office_Type', 'Sub_Office_Name', 'Sub_Division_Name', 'Item_ID', 'Item_Name', 'Item_Description', 'Indent_Qty', 'Unit_Type', 'Remarks', 'Purchase_No', 'Ack_Received', 'Ack_Received_Date'],
      ...shown.map((r) => {
        const o = offices[r.office_ref] || {}, i = items[r.item_ref] || {}
        return [fmtDate(r.indent_date), r.year_id, r.indent_no, o.office_name, o.office_id, o.office_type, o.sub_office_name, o.sub_division, i.item_code, i.name, i.description, Number(r.qty), i.unit_type, r.remarks, r.purchase_no, r.ack_received ? 'Yes' : 'No', r.ack_date ? fmtDate(r.ack_date) : '']
      })],
  }]).catch(fail)

  if (!lk.loaded) return <p className="muted">Loading…</p>

  return (
    <>
      <div className="card row wrap gap" style={{ alignItems: 'flex-end' }}>
        {canEdit && <button className="btn primary" onClick={() => setMode('office')}>+ New indent (one office)</button>}
        {canEdit && <button className="btn primary" onClick={() => setMode('bulk')}>+ Issue items to many offices</button>}
        <div className="field" style={{ margin: 0 }}><label>From</label><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
        <div className="field" style={{ margin: 0 }}><label>To</label><input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></div>
        <div className="field" style={{ margin: 0 }}>
          <label>Item</label>
          <select value={item} onChange={(e) => setItem(e.target.value)}>
            <option value="">All items</option>
            {lk.items.map((i) => <option key={i.id} value={i.id}>{i.name} – {i.description}</option>)}
          </select>
        </div>
        <input className="grow" placeholder="Search office / S.O / indent no" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="btn c-green" onClick={doExport}>Export</button>
      </div>

      {totals.length > 0 && (
        <div className="chips">
          {totals.slice(0, 12).map(([id, qty]) => <span key={id} className="chip"><b>{items[id]?.name}</b> {fmtNum(qty)} {items[id]?.unit_type}</span>)}
        </div>
      )}

      <div className="card">
        <div className="table-wrap" style={{ maxHeight: '68vh' }}>
          {!rows ? <p className="muted center-text">Loading…</p> : (
            <table>
              <thead><tr><th>Office_Name</th><th>Indent_Date</th><th>Year_ID</th><th className="num">Indent_No</th><th>Office_ID</th><th>Item_ID</th><th>Item_Name</th><th>Item_Description</th><th className="num">Indent_Qty</th><th>Unit_Type</th><th>Remarks</th><th>Sub_Office</th><th>Ack</th>{canEdit && <th></th>}</tr></thead>
              <tbody>
                {shown.map((r) => {
                  const o = offices[r.office_ref] || {}, i = items[r.item_ref] || {}
                  return (
                    <tr key={r.id}>
                      <td><b>{o.office_name}</b></td><td>{fmtDate(r.indent_date)}</td><td>{r.year_id}</td><td className="num">{r.indent_no}</td>
                      <td>{o.office_id}</td><td>{i.item_code}</td><td>{i.name}</td><td>{i.description}</td>
                      <td className="num">{fmtNum(r.qty)}</td><td>{i.unit_type}</td><td>{r.remarks}</td><td>{o.sub_office_name}</td>
                      <td>{r.ack_received ? <span className="pill ok">Received</span> : <span className="pill bad">Pending</span>}</td>
                      {canEdit && (
                        <td className="right nowrap">
                          <button className="btn sm" onClick={() => setEditing(r)}>Edit</button>{' '}
                          <button className="btn sm danger" onClick={() => remove(r)}>Delete</button>
                        </td>
                      )}
                    </tr>
                  )
                })}
                {!shown.length && <tr><td colSpan={14} className="muted center-text">No indents in this period.</td></tr>}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {mode && <NewIndent mode={mode} divisionId={divisionId} lk={lk} balance={balance}
        onClose={() => setMode(null)} onSaved={(n) => { setMode(null); setToast({ text: `${n} indent line(s) saved` }); load() }} onErr={fail} />}
      {editing && <EditLine row={editing} lk={lk} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load() }} onErr={fail} />}
      <Toast msg={toast} onClose={() => setToast(null)} />
    </>
  )
}

// Next indent number for an office in the financial year of `date`.
async function nextIndentNo(officeRef, date) {
  const { data } = await supabase.from('stock_issues').select('indent_no').eq('office_ref', officeRef)
    .eq('year_id', finYear(date)).order('indent_no', { ascending: false }).limit(1)
  return (data?.[0]?.indent_no || 0) + 1
}

// Last supply per office (any item) and per office+item, from every indent of the division.
function useLastSupply(divisionId) {
  const [last, setLast] = useState(null)
  useEffect(() => {
    fetchAll(() => supabase.from('stock_issues').select('id, office_ref, item_ref, indent_date, indent_no, qty')
      .eq('division_id', divisionId).order('indent_date', { ascending: false }).order('id'))
      .then((all) => {
        const office = {}, item = {}
        for (const r of all) {
          if (!office[r.office_ref]) office[r.office_ref] = r
          const k = `${r.office_ref}|${r.item_ref}`
          if (!item[k]) item[k] = r
          else if (item[k].indent_date === r.indent_date) item[k] = { ...item[k], qty: Number(item[k].qty) + Number(r.qty) }
        }
        setLast({ office, item })
      })
      .catch(() => setLast({ office: {}, item: {} }))
  }, [divisionId])
  return last
}

const ago = (iso) => {
  const d = Math.round((new Date(todayIST()) - new Date(iso)) / 86400000)
  return d <= 0 ? 'today' : d === 1 ? '1 day ago' : `${d} days ago`
}

const officeLabel = (o) => `${o.office_name} (${o.office_type}) – ${o.office_id}`

// Type to filter, then click (or press Enter for the first match): the chosen office fills the box.
function OfficeSearch({ offices, value, onChange }) {
  const chosen = offices.find((o) => o.id === value)
  const [q, setQ] = useState(chosen ? officeLabel(chosen) : '')
  const [open, setOpen] = useState(!chosen)
  const list = offices.filter((o) => o.active && (!q || `${o.office_name} ${o.office_id} ${o.sub_office_name}`.toLowerCase().includes(q.toLowerCase())))
  const pick = (id) => {
    const o = offices.find((x) => x.id === id)
    if (!o) return
    onChange(id)
    setQ(officeLabel(o))
    setOpen(false)
  }
  return (
    <div className="field">
      <label>Office *</label>
      <input placeholder="Type office name / ID, then pick from the list" value={q}
        onFocus={(e) => { if (chosen) e.target.select() }}
        onChange={(e) => { setQ(e.target.value); setOpen(true); if (value) onChange('') }}
        onKeyDown={(e) => { if (e.key === 'Enter' && open) { e.preventDefault(); if (list[0]) pick(list[0].id) } }} />
      {open && (
        <select size={6} value={value} onChange={(e) => pick(e.target.value)} onClick={(e) => pick(e.target.value)} style={{ marginTop: 4 }}>
          {list.slice(0, 300).map((o) => <option key={o.id} value={o.id}>{officeLabel(o)}</option>)}
        </select>
      )}
      {open && !list.length && <span className="muted small">No office matches “{q}”.</span>}
    </div>
  )
}

function NewIndent({ mode, divisionId, lk, balance, onClose, onSaved, onErr }) {
  const [date, setDate] = useState(todayIST())
  const [office, setOffice] = useState('')
  const [indentNo, setIndentNo] = useState('')
  const [lines, setLines] = useState([{ item_ref: '', qty: '', remarks: '', purchase_no: '' }])
  const [bulk, setBulk] = useState({ type: 'SPO', picked: [], find: '' })
  const [bulkLines, setBulkLines] = useState([{ item_ref: '', qty: '', remarks: '', purchase_no: '' }])
  const [busy, setBusy] = useState(false)
  const last = useLastSupply(divisionId)
  const lastOffice = (off) => last?.office[off]
  const lastItem = (off, it) => last?.item[`${off}|${it}`]
  // Latest supply to an office among the given items (or any item if none chosen).
  const lastFor = (off, its) => {
    if (!its.length) return lastOffice(off)
    return its.map((it) => lastItem(off, it)).filter(Boolean).sort((a, b) => b.indent_date.localeCompare(a.indent_date))[0]
  }

  useEffect(() => {
    if (mode === 'office' && office) nextIndentNo(office, date).then((n) => setIndentNo(String(n)))
  }, [office, date])

  const items = lk.byId('items')
  const setLine = (i, k, v) => setLines(lines.map((l, j) => (j === i ? { ...l, [k]: v } : l)))
  const setBulkLine = (i, k, v) => setBulkLines(bulkLines.map((l, j) => (j === i ? { ...l, [k]: v } : l)))
  const warn = (itemRef, qty) => itemRef && Number(qty) > (balance[itemRef] ?? 0)

  const bulkOffices = lk.offices.filter((o) => o.active && (!bulk.type || o.office_type === bulk.type) &&
    (!bulk.find || `${o.office_name} ${o.office_id} ${o.sub_office_name}`.toLowerCase().includes(bulk.find.toLowerCase())))
  const goodBulk = bulkLines.filter((l) => l.item_ref && Number(l.qty) > 0)
  const goodBulkItems = [...new Set(bulkLines.filter((l) => l.item_ref).map((l) => l.item_ref))]

  const save = async (e) => {
    e.preventDefault()
    setBusy(true)
    try {
      let rows = []
      if (mode === 'office') {
        if (!office) throw new Error('Choose an office')
        rows = lines.filter((l) => l.item_ref && Number(l.qty) > 0).map((l) => ({
          division_id: divisionId, indent_date: date, indent_no: Number(indentNo || 1), office_ref: office,
          item_ref: l.item_ref, qty: Number(l.qty), remarks: l.remarks.trim(), purchase_no: l.purchase_no.trim(),
        }))
        if (!rows.length) throw new Error('Add at least one item with quantity')
      } else {
        if (!goodBulk.length) throw new Error('Add at least one item with quantity')
        if (!bulk.picked.length) throw new Error('Tick at least one office')
        // One indent number per office; all items for that office share it.
        const nos = await Promise.all(bulk.picked.map((off) => nextIndentNo(off, date)))
        bulk.picked.forEach((off, k) => {
          for (const l of goodBulk) {
            rows.push({ division_id: divisionId, indent_date: date, indent_no: nos[k], office_ref: off,
              item_ref: l.item_ref, qty: Number(l.qty), remarks: l.remarks.trim(), purchase_no: l.purchase_no.trim() })
          }
        })
      }
      const total = {}
      for (const r of rows) total[r.item_ref] = (total[r.item_ref] || 0) + r.qty
      const short = Object.entries(total).filter(([id, q]) => q > (balance[id] ?? 0))
      if (short.length && !window.confirm(`Not enough stock:\n${short.map(([id, q]) => `${items[id]?.name}: issuing ${q}, available ${balance[id] ?? 0}`).join('\n')}\n\nSave anyway?`)) { setBusy(false); return }
      const { error } = await supabase.from('stock_issues').insert(rows)
      if (error) throw error
      onSaved(rows.length)
    } catch (err) { onErr(err) } finally { setBusy(false) }
  }

  return (
    <div className="modal-bg" onClick={onClose}>
      <form className="card modal wide-modal" onClick={(e) => e.stopPropagation()} onSubmit={save}>
        <h3>{mode === 'office' ? 'New indent – one office' : 'Issue items to many offices'}</h3>
        <div className="field" style={{ maxWidth: 200 }}><label>Indent date</label><input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>

        {mode === 'office' ? (
          <>
            <div className="grid2">
              <OfficeSearch offices={lk.offices} value={office} onChange={setOffice} />
              <div className="field"><label>Indent No (auto, {finYear(date)})</label><input value={indentNo} onChange={(e) => setIndentNo(e.target.value.replace(/\D/g, ''))} /></div>
            </div>
            {office && (
              <p className="small" style={{ margin: '0 0 8px' }}>
                <b>Last date of supply:</b>{' '}
                {!last ? <span className="muted">checking…</span>
                  : lastOffice(office) ? <>{fmtDate(lastOffice(office).indent_date)} <span className="muted">({ago(lastOffice(office).indent_date)}, indent no {lastOffice(office).indent_no} / {finYear(lastOffice(office).indent_date)})</span></>
                    : <span className="muted">never supplied</span>}
              </p>
            )}
            <table className="lines">
              <thead><tr><th>Item</th><th className="num">Qty</th><th>Last supplied</th><th>Remarks</th><th>Purchase No</th><th></th></tr></thead>
              <tbody>
                {lines.map((l, i) => (
                  <tr key={i}>
                    <td>
                      <select value={l.item_ref} onChange={(e) => setLine(i, 'item_ref', e.target.value)}>
                        <option value="">Choose item…</option>
                        {lk.items.map((it) => <option key={it.id} value={it.id}>{it.name} – {it.description} (avail {fmtNum(balance[it.id] ?? 0, 0)})</option>)}
                      </select>
                    </td>
                    <td><input inputMode="decimal" style={{ width: 90 }} className={warn(l.item_ref, l.qty) ? 'bad-input' : ''} value={l.qty} onChange={(e) => setLine(i, 'qty', e.target.value)} /></td>
                    <td className="small nowrap">{office && l.item_ref && last ? (lastItem(office, l.item_ref)
                      ? <>{fmtDate(lastItem(office, l.item_ref).indent_date)} <span className="muted">· {fmtNum(lastItem(office, l.item_ref).qty)}</span></>
                      : <span className="muted">never</span>) : ''}</td>
                    <td><input value={l.remarks} onChange={(e) => setLine(i, 'remarks', e.target.value)} /></td>
                    <td><input value={l.purchase_no} onChange={(e) => setLine(i, 'purchase_no', e.target.value)} /></td>
                    <td>{lines.length > 1 && <button type="button" className="btn sm" onClick={() => setLines(lines.filter((_, j) => j !== i))}>✕</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <button type="button" className="btn sm" onClick={() => setLines([...lines, { item_ref: '', qty: '', remarks: '', purchase_no: '' }])}>+ Add item</button>
          </>
        ) : (
          <>
            <table className="lines">
              <thead><tr><th>Item</th><th className="num">Qty per office</th><th>Remarks</th><th>Purchase No</th><th></th></tr></thead>
              <tbody>
                {bulkLines.map((l, i) => (
                  <tr key={i}>
                    <td>
                      <select value={l.item_ref} onChange={(e) => setBulkLine(i, 'item_ref', e.target.value)}>
                        <option value="">Choose item…</option>
                        {lk.items.map((it) => <option key={it.id} value={it.id}>{it.name} – {it.description} (avail {fmtNum(balance[it.id] ?? 0, 0)})</option>)}
                      </select>
                    </td>
                    <td><input inputMode="decimal" style={{ width: 90 }} className={warn(l.item_ref, Number(l.qty || 0) * bulk.picked.length) ? 'bad-input' : ''} value={l.qty} onChange={(e) => setBulkLine(i, 'qty', e.target.value)} /></td>
                    <td><input value={l.remarks} onChange={(e) => setBulkLine(i, 'remarks', e.target.value)} /></td>
                    <td><input value={l.purchase_no} onChange={(e) => setBulkLine(i, 'purchase_no', e.target.value)} /></td>
                    <td>{bulkLines.length > 1 && <button type="button" className="btn sm" onClick={() => setBulkLines(bulkLines.filter((_, j) => j !== i))}>✕</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <button type="button" className="btn sm" onClick={() => setBulkLines([...bulkLines, { item_ref: '', qty: '', remarks: '', purchase_no: '' }])}>+ Add item</button>
            <div className="grid4" style={{ marginTop: 10 }}>
              <div className="field">
                <label>Office type</label>
                <select value={bulk.type} onChange={(e) => setBulk({ ...bulk, type: e.target.value })}>
                  <option value="">All</option>
                  {[...new Set(lk.offices.map((o) => o.office_type))].filter(Boolean).sort().map((t) => <option key={t}>{t}</option>)}
                </select>
              </div>
              <div className="field span2"><label>Find office</label><input placeholder="Type office name / ID / S.O to filter" value={bulk.find} onChange={(e) => setBulk({ ...bulk, find: e.target.value })} /></div>
            </div>
            <div className="row gap wrap" style={{ marginBottom: 6 }}>
              <button type="button" className="btn sm" onClick={() => setBulk({ ...bulk, picked: [...new Set([...bulk.picked, ...bulkOffices.map((o) => o.id)])] })}>Tick all shown ({bulkOffices.length})</button>
              <button type="button" className="btn sm" onClick={() => setBulk({ ...bulk, picked: [] })}>Clear</button>
              <span className="muted small">{bulk.picked.length} offices ticked × {goodBulk.length} item(s) = {bulk.picked.length * goodBulk.length} indent lines · each office gets its next indent number · last supply date shown {goodBulkItems.length ? 'for the chosen item(s)' : 'for any item'}</span>
            </div>
            <div className="checklist">
              {bulkOffices.map((o) => (
                <label key={o.id} className="check">
                  <input type="checkbox" checked={bulk.picked.includes(o.id)}
                    onChange={(e) => setBulk({ ...bulk, picked: e.target.checked ? [...bulk.picked, o.id] : bulk.picked.filter((x) => x !== o.id) })} />
                  <span>{o.office_name}
                    <span className="muted small" style={{ display: 'block' }}>
                      {!last ? '' : (() => {
                        const ls = lastFor(o.id, goodBulkItems)
                        return ls ? `Last supply ${fmtDate(ls.indent_date)} (${ago(ls.indent_date)})` : 'Never supplied'
                      })()}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          </>
        )}
        <div className="row gap" style={{ marginTop: 12 }}>
          <button className="btn primary" disabled={busy}>{busy ? 'Saving…' : 'Save indent'}</button>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </div>
  )
}

function EditLine({ row, lk, onClose, onSaved, onErr }) {
  const [r, setR] = useState({ ...row, qty: String(row.qty) })
  const set = (k) => (e) => setR({ ...r, [k]: e.target.value })
  const save = async (e) => {
    e.preventDefault()
    const { error } = await supabase.from('stock_issues').update({
      indent_date: r.indent_date, indent_no: Number(r.indent_no), office_ref: r.office_ref, item_ref: r.item_ref,
      qty: Number(r.qty), remarks: r.remarks, purchase_no: r.purchase_no,
    }).eq('id', r.id)
    if (error) return onErr(error)
    onSaved()
  }
  return (
    <div className="modal-bg" onClick={onClose}>
      <form className="card modal wide-modal" onClick={(e) => e.stopPropagation()} onSubmit={save}>
        <h3>Edit indent line</h3>
        <div className="grid4">
          <div className="field"><label>Indent date</label><input type="date" value={r.indent_date} onChange={set('indent_date')} /></div>
          <div className="field"><label>Indent No</label><input value={r.indent_no} onChange={set('indent_no')} /></div>
          <div className="field span2"><label>Office</label>
            <select value={r.office_ref} onChange={set('office_ref')}>{lk.offices.map((o) => <option key={o.id} value={o.id}>{o.office_name} – {o.office_id}</option>)}</select></div>
          <div className="field span2"><label>Item</label>
            <select value={r.item_ref} onChange={set('item_ref')}>{lk.items.map((i) => <option key={i.id} value={i.id}>{i.name} – {i.description}</option>)}</select></div>
          <div className="field"><label>Qty</label><input value={r.qty} onChange={set('qty')} /></div>
          <div className="field"><label>Purchase No</label><input value={r.purchase_no} onChange={set('purchase_no')} /></div>
          <div className="field span-all"><label>Remarks</label><input value={r.remarks} onChange={set('remarks')} /></div>
        </div>
        <div className="row gap"><button className="btn primary">Save</button><button type="button" className="btn" onClick={onClose}>Cancel</button></div>
      </form>
    </div>
  )
}

export default function SaleIndent() {
  return <StockShell title="Sale Indent">{(divisionId) => <Inner divisionId={divisionId} />}</StockShell>
}
