import { useEffect, useMemo, useState, useCallback } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../supabase'
import { useAuth } from '../auth'
import { useActiveDivision } from '../hooks'
import { fetchAll, fmtTime, copyText, downloadCSV, errMsg } from '../utils'
import { CATS, KINDS, shortSub, fmtPin, fmtMobile, awOffice, tidyName, areaLink } from '../area'
import DivisionPicker from '../components/DivisionPicker'
import Toast from '../components/Toast'
import ImageButton from '../components/ImageButton'
import Icon from '../components/Icon'

// Area Directory (module 'area'): approve what offices send from the public link, keep the directory, set the contact person.
export default function AreaAdmin() {
  const ctx = useActiveDivision()
  const [toast, setToast] = useState(null)
  return (
    <>
      <div className="crumbs"><Link to="/">Home</Link><span>›</span><b>Area Directory</b></div>
      <h2>Area Directory</h2>
      <p className="muted small" style={{ marginTop: -6 }}>
        Offices send their areas, streets, villages and addressees from the public link. They appear in the PIN Code Directory after approval here.
      </p>
      <DivisionPicker ctx={ctx} />
      {ctx.division
        ? <AreaDivision key={ctx.division.id} division={ctx.division} onToast={setToast} />
        : <p className="muted">{ctx.canPick ? 'Select a division.' : 'Your account has no division yet.'}</p>}
      <Toast msg={toast} onClose={() => setToast(null)} />
    </>
  )
}

function AreaDivision({ division, onToast }) {
  const { levelOf } = useAuth()
  const canEdit = levelOf('area') >= 2
  const canAdmin = levelOf('area') >= 3
  const [offices, setOffices] = useState(null)
  const [entries, setEntries] = useState(null)
  const [tab, setTab] = useState('pending')
  const ok = (text) => onToast({ text })
  const fail = (e) => onToast({ type: 'err', text: errMsg(e) })

  const load = useCallback(async () => {
    try {
      const [o, e] = await Promise.all([
        fetchAll(() => supabase.rpc('area_offices', { p_division: division.id })),
        fetchAll(() => supabase.from('area_entries')
          .select('id, office_ref, kind, name, beat_no, status, replaces, submitted_by, source, review_note, created_at, reviewed_at')
          .eq('division_id', division.id).order('created_at', { ascending: false })),
      ])
      setOffices(o); setEntries(e)
    } catch (err) {
      setOffices([]); setEntries([])
      fail(/area_|function|relation/i.test(errMsg(err)) ? 'Area Directory is not set up in the database yet. Run supabase/area-directory.sql once.' : err)
    }
  }, [division.id])
  useEffect(() => { load() }, [load])

  const officeMap = useMemo(() => new Map((offices || []).map((o) => [o.id, o])), [offices])
  const byId = useMemo(() => new Map((entries || []).map((e) => [e.id, e])), [entries])

  if (!offices || !entries) return <div className="loading"><span className="spinner" />Loading…</div>

  const pending = entries.filter((e) => e.status === 'pending')
  const approved = entries.filter((e) => e.status === 'approved' && !e.replaces)
  const withAreas = offices.filter((o) => Number(o.approved) > 0).length

  return (
    <>
      <div className="stats">
        <div className="stat"><div className="stat-value">{offices.length}</div><div className="stat-label">Delivery offices</div></div>
        <div className="stat ok click" onClick={() => setTab('offices')}><div className="stat-value">{withAreas}</div><div className="stat-label">Offices with areas</div></div>
        <div className="stat bad click" onClick={() => setTab('offices')}><div className="stat-value">{offices.length - withAreas}</div><div className="stat-label">No areas yet</div></div>
        <div className="stat click" onClick={() => setTab('pending')}><div className="stat-value" style={{ color: '#b54708' }}>{pending.length}</div><div className="stat-label">Awaiting approval</div></div>
        <div className="stat click" onClick={() => setTab('directory')}><div className="stat-value">{approved.length}</div><div className="stat-label">Approved entries</div></div>
      </div>
      <div className="seg wide">
        <button className={tab === 'pending' ? 'on' : ''} onClick={() => setTab('pending')}>Awaiting ({pending.length})</button>
        <button className={tab === 'directory' ? 'on' : ''} onClick={() => setTab('directory')}>Directory</button>
        <button className={tab === 'offices' ? 'on' : ''} onClick={() => setTab('offices')}>Offices</button>
        <button className={tab === 'settings' ? 'on' : ''} onClick={() => setTab('settings')}>Link &amp; contact</button>
      </div>
      {tab === 'pending' && <Pending rows={pending} officeMap={officeMap} byId={byId} canEdit={canEdit} reload={load} ok={ok} fail={fail} />}
      {tab === 'directory' && <Directory rows={approved} offices={offices} officeMap={officeMap} canEdit={canEdit} division={division} reload={load} ok={ok} fail={fail} />}
      {tab === 'offices' && <Coverage offices={offices} division={division} ok={ok} />}
      {tab === 'settings' && <Settings division={division} canAdmin={canAdmin} ok={ok} fail={fail} />}
    </>
  )
}

function SubFilter({ offices, value, onChange }) {
  const subs = [...new Set(offices.map((o) => o.sub_division || ''))].sort()
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} aria-label="Sub division">
      <option value="">All sub divisions</option>
      {subs.map((s) => <option key={s} value={s}>{shortSub(s)}</option>)}
    </select>
  )
}

function Pending({ rows, officeMap, byId, canEdit, reload, ok, fail }) {
  const [sub, setSub] = useState('')
  const [q, setQ] = useState('')
  const [sel, setSel] = useState(() => new Set())
  const [busy, setBusy] = useState(false)
  const offices = [...officeMap.values()]
  const needle = q.trim().toLowerCase()
  const list = rows.filter((r) => {
    const o = officeMap.get(r.office_ref)
    if (!o) return false
    if (sub && (o.sub_division || '') !== sub) return false
    return !needle || `${r.name} ${o.office_name} ${o.office_pincode}`.toLowerCase().includes(needle)
  })
  const groups = useMemo(() => {
    const m = new Map()
    for (const r of list) (m.get(r.office_ref) || m.set(r.office_ref, []).get(r.office_ref)).push(r)
    return [...m.entries()].map(([id, items]) => [officeMap.get(id), items])
      .sort((a, b) => (a[0].sub_division || '').localeCompare(b[0].sub_division || '') || a[0].office_name.localeCompare(b[0].office_name))
  }, [list, officeMap])

  const toggle = (id) => setSel((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n })
  const toggleMany = (ids, on) => setSel((s) => { const n = new Set(s); ids.forEach((id) => (on ? n.add(id) : n.delete(id))); return n })
  const allIds = list.map((r) => r.id)
  const selected = allIds.filter((id) => sel.has(id))

  const review = async (ids, approve) => {
    if (!ids.length) return
    let note = ''
    if (!approve) {
      note = window.prompt(`Reject ${ids.length} ${ids.length === 1 ? 'entry' : 'entries'}? Reason (optional):`, '')
      if (note === null) return
    }
    setBusy(true)
    const { data, error } = await supabase.rpc('area_review', { p_ids: ids, p_approve: approve, p_note: note })
    setBusy(false)
    if (error) return fail(error)
    setSel(new Set())
    ok(`${data} ${data === 1 ? 'entry' : 'entries'} ${approve ? 'approved' : 'rejected'}`)
    reload()
  }

  return (
    <div className="card">
      <div className="row gap wrap" style={{ marginBottom: 12 }}>
        <SubFilter offices={offices} value={sub} onChange={setSub} />
        <input className="grow" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, office or PIN" />
      </div>
      {canEdit && list.length > 0 && (
        <div className="row gap wrap" style={{ marginBottom: 12 }}>
          <label className="check"><input type="checkbox" checked={selected.length === allIds.length} onChange={(e) => toggleMany(allIds, e.target.checked)} />Select all ({allIds.length})</label>
          <span className="grow" />
          <button className="btn primary" disabled={busy || !selected.length} onClick={() => review(selected, true)}><Icon name="check" size={16} />Approve selected ({selected.length})</button>
          <button className="btn danger" disabled={busy || !selected.length} onClick={() => review(selected, false)}>Reject selected</button>
        </div>
      )}
      {!canEdit && <div className="note">You have view-only access. Users with <b>Edit</b> on Area Directory approve entries.</div>}
      {!list.length && <div className="muted center-text">{rows.length ? 'Nothing matches the filter.' : 'Nothing is awaiting approval 🎉'}</div>}
      {groups.map(([o, items]) => (
        <div key={o.id} className="subcard" style={{ background: '#fff', borderStyle: 'solid' }}>
          <div className="row gap wrap between" style={{ marginBottom: 6 }}>
            <div>
              <b>{o.office_name}</b> <span className="badge grey">{o.category}</span>
              <div className="muted small">PIN {fmtPin(o.office_pincode)} · {shortSub(o.sub_division)}{awOffice(o) && ` · A/w ${awOffice(o)}`} · {o.approved} listed</div>
            </div>
            {canEdit && <button className="btn sm" disabled={busy} onClick={() => review(items.map((r) => r.id), true)}>Approve all {items.length}</button>}
          </div>
          <div className="table-wrap">
            <table>
              <tbody>
                {items.map((r) => {
                  const orig = r.replaces ? byId.get(r.replaces) : null
                  return (
                    <tr key={r.id}>
                      {canEdit && <td style={{ width: 30 }}><input type="checkbox" checked={sel.has(r.id)} onChange={() => toggle(r.id)} aria-label={`Select ${r.name}`} /></td>}
                      <td>
                        <b>{r.name}</b>
                        <div className="muted small">
                          {r.kind === 'addressee' ? 'Addressee / Firm' : 'Area'}{r.beat_no && ` · Beat ${r.beat_no}`}
                          {r.submitted_by && ` · by ${r.submitted_by}`} · {fmtTime(r.created_at)}
                        </div>
                        {orig && <div className="small warn-text">Change of: {orig.name}{orig.beat_no ? ` (Beat ${orig.beat_no})` : ''}</div>}
                      </td>
                      {canEdit && (
                        <td className="right nowrap">
                          <button className="btn sm" disabled={busy} onClick={() => review([r.id], true)}>Approve</button>{' '}
                          <button className="btn sm danger" disabled={busy} onClick={() => review([r.id], false)}>Reject</button>
                        </td>
                      )}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      ))}
    </div>
  )
}

function Directory({ rows, offices, officeMap, canEdit, division, reload, ok, fail }) {
  const [sub, setSub] = useState('')
  const [cat, setCat] = useState('')
  const [q, setQ] = useState('')
  const [adding, setAdding] = useState(false)
  const needle = q.trim().toLowerCase()
  const list = rows.filter((r) => {
    const o = officeMap.get(r.office_ref)
    if (!o) return false
    if (sub && (o.sub_division || '') !== sub) return false
    if (cat && o.category !== cat) return false
    return !needle || `${r.name} ${o.office_name} ${o.office_pincode}`.toLowerCase().includes(needle)
  }).sort((a, b) => officeMap.get(a.office_ref).office_name.localeCompare(officeMap.get(b.office_ref).office_name) || a.name.localeCompare(b.name))

  const edit = async (r) => {
    const name = window.prompt('Name:', r.name)
    if (name === null) return
    const beat = window.prompt('Beat No. (blank for none):', r.beat_no || '')
    if (beat === null) return
    const { error } = await supabase.from('area_entries').update({ name: tidyName(name), beat_no: beat.trim() }).eq('id', r.id)
    if (error) return fail(/duplicate|unique/i.test(error.message) ? 'That name is already listed for this office' : error)
    ok('Saved'); reload()
  }
  const remove = async (r) => {
    if (!window.confirm(`Delete “${r.name}” from the directory?`)) return
    const { error } = await supabase.from('area_entries').delete().eq('id', r.id)
    if (error) return fail(error)
    ok('Deleted'); reload()
  }
  const exportCsv = () => downloadCSV(`area-directory-${division.slug}.csv`, list.map((r) => {
    const o = officeMap.get(r.office_ref)
    return {
      Sub_Division: o.sub_division, Office_Name: o.office_name, Office_Type: o.category, Pincode: o.office_pincode,
      Account_Office: awOffice(o), Type: r.kind === 'addressee' ? 'Addressee' : 'Area', Name: r.name, Beat_No: r.beat_no,
      Sent_By: r.submitted_by || (r.source === 'admin' ? 'Division' : ''),
    }
  }))

  return (
    <div className="card">
      <div className="row gap wrap" style={{ marginBottom: 12 }}>
        <SubFilter offices={offices} value={sub} onChange={setSub} />
        <select value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Office type">
          <option value="">HO / SO / BO</option>
          {CATS.map((c) => <option key={c.key} value={c.key}>{c.key}</option>)}
        </select>
        <input className="grow" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, office or PIN" />
        <button className="btn c-green" onClick={exportCsv} disabled={!list.length}>Export CSV</button>
        {canEdit && <button className="btn primary" onClick={() => setAdding((a) => !a)}><Icon name="plus" size={16} />Add entry</button>}
      </div>
      {adding && <AddEntry offices={offices} onDone={() => { setAdding(false); reload() }} ok={ok} fail={fail} />}
      <div className="muted small" style={{ marginBottom: 8 }}>{list.length} entries</div>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Name</th><th>Type</th><th>Beat</th><th>Office</th><th>PIN</th><th>Sub division</th>{canEdit && <th></th>}</tr></thead>
          <tbody>
            {list.slice(0, 500).map((r) => {
              const o = officeMap.get(r.office_ref)
              return (
                <tr key={r.id}>
                  <td><b>{r.name}</b></td>
                  <td>{r.kind === 'addressee' ? 'Addressee' : 'Area'}</td>
                  <td>{r.beat_no}</td>
                  <td>{o.office_name}</td>
                  <td className="nowrap">{fmtPin(o.office_pincode)}</td>
                  <td>{shortSub(o.sub_division)}</td>
                  {canEdit && (
                    <td className="right nowrap">
                      <button className="btn sm" onClick={() => edit(r)}>Edit</button>{' '}
                      <button className="btn sm danger" onClick={() => remove(r)}>Delete</button>
                    </td>
                  )}
                </tr>
              )
            })}
            {!list.length && <tr><td colSpan={7} className="muted center-text">No entries.</td></tr>}
          </tbody>
        </table>
      </div>
      {list.length > 500 && <p className="muted small">Showing 500 of {list.length}. Use the filters, or Export CSV for all.</p>}
    </div>
  )
}

function AddEntry({ offices, onDone, ok, fail }) {
  const [office, setOffice] = useState('')
  const [q, setQ] = useState('')
  const [kind, setKind] = useState('area')
  const [names, setNames] = useState('')
  const [beat, setBeat] = useState('')
  const [busy, setBusy] = useState(false)
  const opts = offices.filter((o) => !q || `${o.office_name} ${o.office_pincode}`.toLowerCase().includes(q.toLowerCase())).slice(0, 200)

  const save = async (e) => {
    e.preventDefault()
    const list = [...new Set(names.split('\n').map(tidyName).filter((n) => n.length >= 2))]
    if (!office) return fail('Select the office')
    if (!list.length) return fail('Enter at least one name')
    setBusy(true)
    const { error } = await supabase.from('area_entries').insert(list.map((name) => ({
      office_ref: office, kind, name, beat_no: beat.trim(), status: 'approved', source: 'admin',
    })))
    setBusy(false)
    if (error) return fail(/duplicate|unique/i.test(error.message) ? 'One of these names is already listed for this office' : error)
    ok(`${list.length} added`)
    onDone()
  }

  return (
    <form className="subcard" onSubmit={save}>
      <div className="row gap wrap">
        <div className="field grow"><label>Find office</label><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Office name or PIN" /></div>
        <div className="field grow">
          <label>Office</label>
          <select value={office} onChange={(e) => setOffice(e.target.value)}>
            <option value="">Select office…</option>
            {opts.map((o) => <option key={o.id} value={o.id}>{o.office_name} ({o.office_pincode})</option>)}
          </select>
        </div>
      </div>
      <div className="row gap wrap">
        <div className="field">
          <label>Type</label>
          <select value={kind} onChange={(e) => setKind(e.target.value)}>
            {Object.entries(KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </div>
        <div className="field"><label>Beat No. (optional)</label><input value={beat} onChange={(e) => setBeat(e.target.value)} maxLength={10} style={{ width: 120 }} /></div>
      </div>
      <div className="field"><label>Names — one per line</label><textarea rows={4} value={names} onChange={(e) => setNames(e.target.value)} placeholder={'Gandhi Nagar 2nd Street\nKamaraj Nagar'} /></div>
      <button className="btn primary" disabled={busy}>{busy ? 'Saving…' : 'Add to directory'}</button>
      <span className="muted small"> Added here directly as approved.</span>
    </form>
  )
}

function Coverage({ offices, division, ok }) {
  const [sub, setSub] = useState('')
  const [show, setShow] = useState('none')
  const list = offices.filter((o) => (!sub || (o.sub_division || '') === sub) &&
    (show === 'all' || (show === 'none' ? !Number(o.approved) : Number(o.approved) > 0 && Number(o.approved) < 5)))
  const reminder = `${division.name} – Area Data Collection\nThese offices have ${show === 'none' ? 'no areas' : 'under 5 areas'} listed yet. Please add your areas, streets, villages and addressees:\n${areaLink(division.slug)}\n\n` +
    list.map((o, i) => `${i + 1}. ${o.office_name} (${o.office_pincode})`).join('\n')

  return (
    <div className="card">
      <div className="row gap wrap" style={{ marginBottom: 12 }}>
        <SubFilter offices={offices} value={sub} onChange={setSub} />
        <div className="seg">
          <button className={show === 'none' ? 'on' : ''} onClick={() => setShow('none')}>No areas</button>
          <button className={show === 'low' ? 'on' : ''} onClick={() => setShow('low')}>Under 5</button>
          <button className={show === 'all' ? 'on' : ''} onClick={() => setShow('all')}>All</button>
        </div>
        <span className="grow" />
        <ImageButton className="btn c-wa" file={`area_${show}_${division.slug}`} disabled={!list.length} build={() => ({
          title: { none: 'Offices with No Areas Listed', low: 'Offices with Under 5 Areas', all: 'Area Data Collection' }[show], division: division.name, sub: ['Area Directory', sub && shortSub(sub)],
          blocks: [{ title: `Offices (${list.length})`, cols: ['#', 'Office', 'PIN', 'Sub division', '#Listed', '#Awaiting'],
            rows: list.map((o, i) => [i + 1, o.office_name, fmtPin(o.office_pincode), shortSub(o.sub_division), { t: Number(o.approved), tone: Number(o.approved) ? '' : 'bad' }, Number(o.pending) || '']) }],
        })} />
        {show !== 'all' && list.length > 0 && (
          <>
            <button className="btn" onClick={async () => { await copyText(reminder); ok('Reminder copied') }}>Copy reminder</button>
            <a className="btn c-wa" href={`https://wa.me/?text=${encodeURIComponent(reminder)}`} target="_blank" rel="noreferrer">WhatsApp text</a>
          </>
        )}
      </div>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Office</th><th>Type</th><th>PIN</th><th>Sub division</th><th className="right">Listed</th><th className="right">Awaiting</th></tr></thead>
          <tbody>
            {list.map((o) => (
              <tr key={o.id}>
                <td><b>{o.office_name}</b>{awOffice(o) && <div className="muted small">A/w {awOffice(o)}</div>}</td>
                <td>{o.category}</td>
                <td className="nowrap">{fmtPin(o.office_pincode)}</td>
                <td>{shortSub(o.sub_division)}</td>
                <td className={`right ${Number(o.approved) ? '' : 'bad-text'}`}>{o.approved}</td>
                <td className="right">{Number(o.pending) || ''}</td>
              </tr>
            ))}
            {!list.length && <tr><td colSpan={6} className="muted center-text">No offices.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  )
}

const EMPTY_SET = { is_open: true, contact_name: '', contact_designation: '', contact_mobile: '', note: '' }

function Settings({ division, canAdmin, ok, fail }) {
  const [s, setS] = useState(null)
  const [saved, setSaved] = useState(null)
  const [people, setPeople] = useState([])
  const [approvers, setApprovers] = useState([])
  const [busy, setBusy] = useState(false)
  const link = areaLink(division.slug)

  useEffect(() => {
    supabase.from('area_settings').select('is_open, contact_name, contact_designation, contact_mobile, note').eq('division_id', division.id).maybeSingle()
      .then(({ data }) => { const v = { ...EMPTY_SET, ...(data || {}) }; setS(v); setSaved(v) })
    supabase.from('profiles').select('id, full_name, mobile, role').eq('division_id', division.id).order('full_name').then(async ({ data }) => {
      const list = data || []
      setPeople(list)
      const ids = list.map((p) => p.id)
      const { data: acc } = ids.length ? await supabase.from('module_access').select('user_id, level').eq('module_key', 'area').in('user_id', ids) : { data: [] }
      const lv = new Map((acc || []).map((a) => [a.user_id, a.level]))
      setApprovers(list.filter((p) => p.role === 'admin' || ['edit', 'admin'].includes(lv.get(p.id)))
        .map((p) => ({ ...p, level: p.role === 'admin' ? 'Division admin' : lv.get(p.id) === 'admin' ? 'Module admin' : 'Edit' })))
    })
  }, [division.id])

  if (!s) return <div className="loading"><span className="spinner" /></div>
  const dirty = JSON.stringify(s) !== JSON.stringify(saved)
  const set = (k) => (e) => setS({ ...s, [k]: e.target.value })

  const save = async () => {
    const mob = s.contact_mobile.replace(/\D/g, '')
    if (s.contact_mobile && mob.length !== 10) return fail('Contact mobile must be 10 digits')
    setBusy(true)
    const row = { division_id: division.id, ...s, contact_name: s.contact_name.trim(), contact_designation: s.contact_designation.trim(),
      contact_mobile: mob, note: s.note.trim(), updated_at: new Date().toISOString() }
    const { error } = await supabase.from('area_settings').upsert(row)
    setBusy(false)
    if (error) return fail(error)
    const v = { is_open: row.is_open, contact_name: row.contact_name, contact_designation: row.contact_designation, contact_mobile: row.contact_mobile, note: row.note }
    setS(v); setSaved(v)
    ok('Saved')
  }
  const pick = (id) => {
    const p = people.find((x) => x.id === id)
    if (p) setS({ ...s, contact_name: p.full_name || '', contact_mobile: p.mobile || '' })
  }
  const share = `${division.name} – Area Data Collection for the PIN Code Directory.\nPlease add every area, street, village and addressee your office delivers to:\n${link}` +
    (saved.contact_name ? `\nFor any query: ${saved.contact_name}${saved.contact_designation ? `, ${saved.contact_designation}` : ''}${saved.contact_mobile ? ` · ${fmtMobile(saved.contact_mobile)}` : ''}` : '')

  return (
    <>
      <div className="card">
        <h3><Icon name="link" size={18} />Public link — {division.name}</h3>
        <p className="muted small">One common link for every office of the division. Staff pick Sub Division → HO / SO / BO → their office and add areas. No login needed.</p>
        <div className="linkbox"><a href={link} target="_blank" rel="noreferrer">{link}</a></div>
        <div className="row wrap gap">
          <button className="btn" onClick={async () => { await copyText(link); ok('Link copied') }}>Copy link</button>
          <a className="btn c-wa" href={`https://wa.me/?text=${encodeURIComponent(share)}`} target="_blank" rel="noreferrer">Share on WhatsApp</a>
          <a className="btn" href={`${link}/directory`} target="_blank" rel="noreferrer">Open PIN Directory</a>
        </div>
      </div>

      <div className="card">
        <h3><Icon name="phone" size={18} />Contact for queries &amp; link status</h3>
        <p className="muted small">Shown at the bottom of the public page: “For any query, contact …”.</p>
        {!canAdmin && <div className="note">Only the division admin or an Area Directory module admin can change these.</div>}
        <fieldset disabled={!canAdmin} style={{ border: 0, padding: 0, margin: 0 }}>
          {people.length > 0 && (
            <div className="field">
              <label>Pick a division user (fills name and mobile)</label>
              <select value="" onChange={(e) => pick(e.target.value)}>
                <option value="">Select user…</option>
                {people.map((p) => <option key={p.id} value={p.id}>{p.full_name || p.mobile} · {p.mobile}</option>)}
              </select>
            </div>
          )}
          <div className="row gap wrap">
            <div className="field grow"><label>Contact name</label><input value={s.contact_name} onChange={set('contact_name')} maxLength={80} placeholder="e.g. Smt. Senbagavalli" /></div>
            <div className="field grow"><label>Designation / section</label><input value={s.contact_designation} onChange={set('contact_designation')} maxLength={60} placeholder="e.g. OA, MMU" /></div>
            <div className="field"><label>Mobile</label><input value={s.contact_mobile} onChange={set('contact_mobile')} inputMode="numeric" maxLength={14} placeholder="10 digits" style={{ width: 160 }} /></div>
          </div>
          <div className="field"><label>Message on the first page (optional)</label><textarea rows={2} value={s.note} onChange={set('note')} maxLength={300} placeholder="e.g. Please complete by 31st December." /></div>
          <label className="check" style={{ marginBottom: 12 }}>
            <input type="checkbox" checked={s.is_open} onChange={(e) => setS({ ...s, is_open: e.target.checked })} />
            Link is open for new entries
          </label>
          <div><button className="btn primary" onClick={save} disabled={busy || !dirty}>{busy ? 'Saving…' : 'Save'}</button></div>
        </fieldset>
      </div>

      <div className="card">
        <h3><Icon name="users" size={18} />Who approves</h3>
        <p className="muted small">
          The division admin and users with <b>Edit</b> or <b>Admin</b> on <b>Area Directory</b> can approve entries.
          Give or remove this from <Link to="/users">Users &amp; Access</Link>.
        </p>
        {approvers.length
          ? <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>{approvers.map((p) => <li key={p.id}>{p.full_name || p.mobile} · {p.mobile} <span className="muted">({p.level})</span></li>)}</ul>
          : <p className="muted small">No approvers yet besides the superadmin.</p>}
      </div>
    </>
  )
}
