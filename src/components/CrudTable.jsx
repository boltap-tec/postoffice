import { useEffect, useState, useCallback } from 'react'
import { supabase } from '../supabase'
import { fetchAll, fmtDate, todayIST, errMsg } from '../utils'
import { writeWorkbook } from '../excel'
import Toast from './Toast'
import ImageButton from './ImageButton'
import { useCanEdit } from '../auth'

/*
  Generic list + add/edit/delete for a division-owned table.
  columns: [{ key, label, type: 'text'|'number'|'date'|'select'|'combo'|'textarea', options: [{value,label}],
              suggest: [text] (combo: a list to pick from, any other text allowed too),
              required, hideInTable, hideInForm, render(row), cellText(row), help }]
  image: { title, division } adds a WhatsApp image of the rows shown; a column with noImage is left out of it.
  rowActions(row, reload): extra buttons shown before Edit / Delete (edit users only).
*/
export default function CrudTable({ table, divisionId, columns, order = [], searchKeys = [], derive, newRow = {},
  exportName, filterRow, footer, toolbar, onChanged, rowActions, image, emptyText = 'Nothing here yet.' }) {
  const canEdit = useCanEdit()
  const [rows, setRows] = useState(null)
  const [q, setQ] = useState('')
  const [editing, setEditing] = useState(null)
  const [toast, setToast] = useState(null)
  const fail = (e) => setToast({ type: 'err', text: errMsg(e) })
  const orderKey = JSON.stringify(order)

  const load = useCallback(async () => {
    try {
      setRows(await fetchAll(() => {
        let qb = supabase.from(table).select('*').eq('division_id', divisionId)
        for (const [col, asc] of order) qb = qb.order(col, { ascending: asc !== false })
        return qb.order('id')
      }))
    } catch (e) { fail(e) }
  }, [table, divisionId, orderKey])
  useEffect(() => { load() }, [load])

  const text = (c, r) => (c.cellText ? c.cellText(r) : c.options ? (c.options.find((o) => o.value === r[c.key])?.label ?? '') : r[c.key] ?? '')
  const shown = (rows || []).filter((r) => (!filterRow || filterRow(r)) &&
    (!q || searchKeys.map((k) => text(columns.find((c) => c.key === k) || { key: k }, r)).join(' ').toLowerCase().includes(q.toLowerCase())))

  const save = async (row) => {
    const payload = {}
    for (const c of columns) {
      if (c.hideInForm || c.readOnly) continue
      let v = row[c.key]
      if (c.type === 'number') v = v === '' || v == null ? 0 : Number(v)
      else if (c.type === 'select' || c.type === 'date') v = v || null
      else v = String(v ?? '').trim()
      if (c.required && (v === null || v === '')) return fail(`${c.label} is required`)
      payload[c.key] = v
    }
    const { error } = row.id
      ? await supabase.from(table).update(payload).eq('id', row.id)
      : await supabase.from(table).insert({ ...payload, division_id: divisionId })
    if (error) return fail(/duplicate/.test(error.message) ? 'This ID / code already exists' : error)
    setEditing(null); setToast({ text: 'Saved' }); load(); onChanged?.()
  }

  const remove = async (row) => {
    if (!window.confirm('Delete this record? This cannot be undone.')) return
    const { error } = await supabase.from(table).delete().eq('id', row.id)
    if (error) return fail(/foreign key|violates/.test(error.message) ? 'It is used in other records (purchases / indents), so it cannot be deleted.' : error)
    load(); onChanged?.()
  }

  const tableCols = columns.filter((c) => !c.hideInTable)
  const doExport = () => writeWorkbook(`${exportName || table}.xlsx`, [{
    sheet: exportName || table,
    rows: [columns.map((c) => c.label), ...shown.map((r) => columns.map((c) => text(c, r)))],
  }]).catch(fail)

  const imageCols = tableCols.filter((c) => !c.noImage)
  const tone = (v) => ({ Working: 'ok', Completed: 'ok', Resolved: 'ok', 'Not Working': 'bad', Pending: 'warn', Open: 'warn', 'Not Completed': 'warn' }[v])
  const buildImage = () => ({
    title: image.title, division: image.division, sub: [`As on ${fmtDate(todayIST())}`, q.trim() && `Search: ${q.trim()}`],
    blocks: [{ title: `${image.title} (${shown.length})`, cols: imageCols.map((c) => `${c.type === 'number' ? '#' : ''}${c.label}`),
      rows: shown.map((r) => imageCols.map((c) => { const v = text(c, r); return { t: v, tone: tone(v) } })) }],
  })

  return (
    <div className="card">
      <div className="row wrap gap">
        {canEdit && <button className="btn primary" onClick={() => setEditing({ ...newRow })}>+ Add</button>}
        <input className="grow" placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} />
        {toolbar}
        <button className="btn c-green" onClick={doExport}>Export</button>
        {image && <ImageButton className="btn c-wa" build={buildImage} file={exportName || table} disabled={!shown.length} />}
        <span className="muted small" style={{ alignSelf: 'center' }}>{shown.length} rows</span>
      </div>
      {editing && <EditForm row={editing} columns={columns} derive={derive} onSave={save} onCancel={() => setEditing(null)} />}
      <div className="table-wrap" style={{ marginTop: 10, maxHeight: '68vh' }}>
        {!rows ? <p className="muted center-text">Loading…</p> : (
          <table>
            <thead><tr>{tableCols.map((c) => <th key={c.key} className={c.type === 'number' ? 'num' : ''}>{c.label}</th>)}{canEdit && <th></th>}</tr></thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.id}>
                  {tableCols.map((c) => <td key={c.key} className={c.type === 'number' ? 'num' : ''}>{c.render ? c.render(r) : text(c, r)}</td>)}
                  {canEdit && (
                    <td className="right nowrap">
                      {rowActions?.(r, load)}{' '}
                      <button className="btn sm" onClick={() => setEditing(r)}>Edit</button>{' '}
                      <button className="btn sm danger" onClick={() => remove(r)}>Delete</button>
                    </td>
                  )}
                </tr>
              ))}
              {!shown.length && <tr><td colSpan={tableCols.length + 1} className="muted center-text">{emptyText}</td></tr>}
            </tbody>
            {footer && shown.length > 0 && <tfoot>{footer(shown)}</tfoot>}
          </table>
        )}
      </div>
      <Toast msg={toast} onClose={() => setToast(null)} />
    </div>
  )
}

function EditForm({ row, columns, derive, onSave, onCancel }) {
  const [r, setR] = useState(row)
  const set = (k) => (e) => {
    const next = { ...r, [k]: e.target.value }
    setR(derive ? derive(next, k) : next)
  }
  return (
    <div className="modal-bg" onClick={onCancel}>
      <form className="card modal wide-modal" onClick={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); onSave(r) }}>
        <h3>{r.id ? 'Edit' : 'Add'}</h3>
        <div className="grid4">
          {columns.filter((c) => !c.hideInForm).map((c) => (
            <div className={`field ${c.type === 'textarea' ? 'span-all' : ''}`} key={c.key}>
              <label>{c.label}{c.required ? ' *' : ''}</label>
              {c.type === 'select' ? (
                <select value={r[c.key] ?? ''} onChange={set(c.key)} disabled={c.readOnly}>
                  <option value="">—</option>
                  {c.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              ) : c.type === 'combo' ? (
                <>
                  <input list={`dl-${c.key}`} value={r[c.key] ?? ''} onChange={set(c.key)} autoComplete="off" />
                  <datalist id={`dl-${c.key}`}>{(c.suggest || []).map((o) => <option key={o} value={o} />)}</datalist>
                </>
              ) : c.type === 'textarea' ? (
                <textarea rows={5} value={r[c.key] ?? ''} onChange={set(c.key)} />
              ) : (
                <input type={c.type === 'date' ? 'date' : 'text'} inputMode={c.type === 'number' ? 'decimal' : undefined}
                  value={r[c.key] ?? ''} onChange={set(c.key)} readOnly={c.readOnly} />
              )}
              {c.help && <span className="muted small">{c.help}</span>}
            </div>
          ))}
        </div>
        <div className="row gap">
          <button className="btn primary">Save</button>
          <button type="button" className="btn" onClick={onCancel}>Cancel</button>
        </div>
      </form>
    </div>
  )
}
