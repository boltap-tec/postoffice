import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../supabase'
import { useActiveDivision } from '../hooks'
import { useCanEdit } from '../auth'
import { fetchAll, todayIST, fmtDate, fmtTime, downloadCSV, errMsg } from '../utils'
import { readRows } from '../excel'
import DivisionPicker from '../components/DivisionPicker'
import Toast from '../components/Toast'
import Icon from '../components/Icon'
import ImageButton from '../components/ImageButton'
import { AadharHero, RangePicker, Stat, rangeLabel } from '../components/AadharPerf'
import { parseUidai, compareUidai, verdict, dayVerdict, signed } from '../uidai'

const n = (v) => Number(v).toLocaleString('en-IN')
const uidaiErr = (e) => (e?.code === 'PGRST205' || e?.code === '42P01'
  ? 'The UIDAI table is not in the database yet. Run supabase/aadhar-uidai.sql once in the Supabase SQL Editor, then refresh.' : errMsg(e))
const VIEWS = [['office', 'Office wise'], ['date', 'Date wise'], ['diff', 'Differences']]
const diffClass = (v) => (v ? 'num bad-text' : 'num')

export default function AadharUidai() {
  const ctx = useActiveDivision()
  const { divisionId, division } = ctx
  const canEdit = useCanEdit()
  const [range, setRange] = useState(null) // { divisionId, from, to }; null until the latest UIDAI date is known
  const [data, setData] = useState(null)
  const [none, setNone] = useState(false) // nothing uploaded for this division yet
  const [error, setError] = useState('')
  const [view, setView] = useState('office')
  const [onlyDiff, setOnlyDiff] = useState(false)
  const [open, setOpen] = useState(null)
  const [toast, setToast] = useState(null)
  const request = useRef(0)

  // Start on the latest month UIDAI data was uploaded for.
  const start = useCallback(async () => {
    const id = ++request.current
    setRange(null); setData(null); setNone(false); setError(''); setOpen(null)
    if (!divisionId) return
    const { data: last, error: e } = await supabase.from('aadhar_uidai_counts').select('count_date')
      .eq('division_id', divisionId).order('count_date', { ascending: false }).limit(1)
    if (id !== request.current) return
    if (e) setError(uidaiErr(e))
    else if (!last.length) setNone(true)
    else setRange({ divisionId, from: `${last[0].count_date.slice(0, 8)}01`, to: last[0].count_date })
  }, [divisionId])
  useEffect(() => { start() }, [start])

  // Only the latest request may fill the page, so figures never belong to another period.
  const load = useCallback(async () => {
    if (!range || range.divisionId !== divisionId) return
    const id = ++request.current
    setData(null); setError('')
    try {
      const [stations, entries, counts] = await Promise.all([
        fetchAll(() => supabase.from('aadhar_station_list').select('id, sub_division, office_name, station_id, active')
          .eq('division_id', divisionId).order('id')),
        fetchAll(() => supabase.from('aadhar_entries').select('id, station_ref, entry_date, total')
          .eq('division_id', divisionId).gte('entry_date', range.from).lte('entry_date', range.to).order('id')),
        fetchAll(() => supabase.from('aadhar_uidai_counts').select('station_id, office_name, count_date, total, uploaded_at')
          .eq('division_id', divisionId).gte('count_date', range.from).lte('count_date', range.to).order('count_date').order('station_id')),
      ])
      if (id === request.current) setData({ stations, entries, counts })
    } catch (e) { if (id === request.current) setError(uidaiErr(e)) }
  }, [divisionId, range])
  useEffect(() => { load() }, [load])

  const { dates, rows, byDate } = useMemo(() => (data ? compareUidai(data.stations, data.entries, data.counts) : { dates: [], rows: [], byDate: [] }), [data])
  const uploadedAt = useMemo(() => (data?.counts || []).reduce((a, c) => (c.uploaded_at > a ? c.uploaded_at : a), ''), [data])
  const missing = useMemo(() => {
    const have = new Set(dates)
    return [...new Set((data?.entries || []).map((e) => e.entry_date))].filter((d) => !have.has(d)).sort()
  }, [data, dates])
  const sum = (list, k) => list.reduce((a, r) => a + r[k], 0)
  const uidai = sum(rows, 'uidai'), portal = sum(rows, 'portal')
  const differ = rows.filter((r) => r.wrong.length)
  const shown = onlyDiff ? differ : rows
  const diffs = rows.flatMap((r) => r.wrong.map((d) => ({ ...d, r }))).sort((a, b) => a.date.localeCompare(b.date))
  const label = dates.length ? rangeLabel(dates[0], dates[dates.length - 1]) : ''

  const uploaded = (file) => {
    setToast({ text: `UIDAI counts of ${rangeLabel(file.from, file.to)} saved` })
    setNone(false); setOpen(null)
    setRange({ divisionId, from: file.from, to: file.to })
  }

  const file = `aadhar_uidai_check_${view}_${division?.slug}_${dates[0]}_${dates[dates.length - 1]}`
  const exportCsv = () => downloadCSV(`${file}.csv`, view === 'office'
    ? shown.map((r) => ({ 'Sub Division': r.sub_division, Office: r.office_name, 'Station ID': r.station_id, UIDAI: r.uidai, Portal: r.portal, Difference: r.diff, 'Dates differing': r.wrong.length, Result: verdict(r).text }))
    : view === 'date'
      ? byDate.map((d) => ({ Date: fmtDate(d.date), UIDAI: d.uidai, Portal: d.portal, Difference: d.diff, 'Kits differing': d.wrong }))
      : diffs.map((d) => ({ Date: fmtDate(d.date), 'Sub Division': d.r.sub_division, Office: d.r.office_name, 'Station ID': d.r.station_id, UIDAI: d.uidai, Portal: d.entered ? d.portal : '', Difference: d.diff, Result: dayVerdict(d) })))
  const image = () => {
    const D = (v) => ({ t: signed(v), tone: v ? 'bad' : 'ok' })
    const total = [n(uidai), n(portal), signed(portal - uidai)]
    const block = view === 'office' ? {
      title: 'Office wise', cols: ['Office', '#UIDAI', '#Portal', '#Difference', '#Dates differing', 'Result'],
      rows: shown.map((r) => [{ t: r.office_name, sub: `${r.station_id} · ${r.sub_division}` }, r.uidai, r.portal, D(r.diff), r.wrong.length, { t: verdict(r).text, tone: verdict(r).tone }]),
      total: onlyDiff ? null : ['Total', ...total, '', ''],
    } : view === 'date' ? {
      title: 'Date wise', cols: ['Date', '#UIDAI', '#Portal', '#Difference', '#Kits differing'],
      rows: byDate.map((d) => [fmtDate(d.date), d.uidai, d.portal, D(d.diff), d.wrong]), total: ['Total', ...total, ''],
    } : {
      title: `Differences (${diffs.length})`, empty: 'No differences', cols: ['Date', 'Office', '#UIDAI', '#Portal', '#Difference', 'Result'],
      rows: diffs.map((d) => [fmtDate(d.date), { t: d.r.office_name, sub: d.r.station_id }, d.uidai, d.entered ? d.portal : '-', D(d.diff), dayVerdict(d)]),
    }
    return { title: 'Aadhaar UIDAI Check', division: division.name, sub: label, blocks: [block] }
  }

  return (
    <>
      <AadharHero title="Aadhaar UIDAI Check" sub="Compare the UIDAI counts with the entries saved by the offices" chips={[division?.name, label]} />
      <div className="card row wrap gap filter-card" style={{ alignItems: 'flex-end' }}>
        <DivisionPicker ctx={ctx} />
        {range && <RangePicker from={range.from} to={range.to} onChange={(from, to) => { setOpen(null); setRange({ divisionId, from, to }) }} />}
        {divisionId && <button className="btn sm" onClick={range ? load : start}>Refresh</button>}
      </div>
      {error && <div className="error">{error}</div>}
      {!divisionId && <p className="muted">Select a division.</p>}
      {divisionId && division && canEdit && !error && <UidaiUpload key={divisionId} division={division} onSaved={uploaded} />}
      {none && <p className="muted">No UIDAI data has been uploaded for this division yet.</p>}
      {range && !data && !error && <p className="muted">Loading…</p>}
      {data && !dates.length && <div className="card">No UIDAI data for {rangeLabel(range.from, range.to)}. Upload the report or pick other dates.</div>}

      {data && dates.length > 0 && (
        <>
          <div className="stats">
            <Stat label="UIDAI count" value={uidai} tone="info" icon="id" hint={label} />
            <Stat label="Portal count" value={portal} tone="violet" icon="edit" hint="Entries saved by the offices" />
            <Stat label="Difference" value={portal - uidai} tone={portal === uidai ? 'ok' : 'bad'} icon="swap" hint={portal === uidai ? 'Totals are equal' : portal < uidai ? 'Less in portal' : 'More in portal'} />
            <Stat label="Kits matched" value={rows.length - differ.length} suffix={` / ${rows.length}`} tone="ok" icon="check" hint="Equal on every date" />
            <Stat label="Kits differing" value={differ.length} tone={differ.length ? 'warn' : 'ok'} icon="alert" hint={`${diffs.length} dates to check`} />
          </div>
          {missing.length > 0 && (
            <div className="error warn">No UIDAI data for {missing.map(fmtDate).join(', ')}. The portal entries of {missing.length === 1 ? 'this date are' : 'these dates are'} not included in the comparison.</div>
          )}
          <div className="card">
            <div className="row between wrap gap">
              <div className="seg small-seg">
                {VIEWS.map(([k, l]) => <button key={k} type="button" className={view === k ? 'on' : ''} onClick={() => setView(k)}>{l}{k === 'diff' ? ` (${diffs.length})` : ''}</button>)}
              </div>
              <div className="row wrap gap">
                {view === 'office' && <button className={`btn sm ${onlyDiff ? 'primary' : ''}`} aria-pressed={onlyDiff} onClick={() => setOnlyDiff((v) => !v)}>Only differing</button>}
                <ImageButton build={image} file={file} />
                <button className="btn sm c-green" onClick={exportCsv} disabled={view === 'diff' ? !diffs.length : view === 'office' && !shown.length}>Export CSV</button>
              </div>
            </div>
            <div className="table-wrap" style={{ marginTop: 10 }}>
              {view === 'office' && <OfficeTable rows={shown} open={open} onOpen={setOpen} total={{ uidai: sum(shown, 'uidai'), portal: sum(shown, 'portal') }} />}
              {view === 'date' && (
                <table>
                  <thead><tr><th>Date</th><th className="num">UIDAI</th><th className="num">Portal</th><th className="num">Difference</th><th className="num">Kits differing</th></tr></thead>
                  <tbody>
                    {byDate.map((d) => (
                      <tr key={d.date}><td className="nowrap"><b>{fmtDate(d.date)}</b></td><td className="num">{n(d.uidai)}</td><td className="num">{n(d.portal)}</td><td className={diffClass(d.diff)}>{signed(d.diff)}</td><td className="num">{d.wrong}</td></tr>
                    ))}
                  </tbody>
                  <tfoot><tr className="total-row"><td>Total</td><td className="num">{n(uidai)}</td><td className="num">{n(portal)}</td><td className="num">{signed(portal - uidai)}</td><td /></tr></tfoot>
                </table>
              )}
              {view === 'diff' && (
                <table>
                  <thead><tr><th>Date</th><th>Office</th><th>Station ID</th><th className="num">UIDAI</th><th className="num">Portal</th><th className="num">Difference</th><th>Result</th></tr></thead>
                  <tbody>
                    {diffs.map((d) => (
                      <tr key={`${d.date}|${d.r.station_id}`}>
                        <td className="nowrap">{fmtDate(d.date)}</td><td><b>{d.r.office_name}</b><div className="muted small">{d.r.sub_division}</div></td><td>{d.r.station_id}</td>
                        <td className="num">{d.uidai}</td><td className="num">{d.entered ? d.portal : '–'}</td><td className={diffClass(d.diff)}>{signed(d.diff)}</td><td>{dayVerdict(d)}</td>
                      </tr>
                    ))}
                    {!diffs.length && <tr><td colSpan={7} className="ok-text center-text">Every kit matches on every date.</td></tr>}
                  </tbody>
                </table>
              )}
            </div>
            <p className="muted small">Difference = portal minus UIDAI, so a minus figure means entries are short in the portal. {view === 'office' && 'Click an office to see its dates. '}UIDAI data last uploaded {fmtTime(uploadedAt)}.</p>
          </div>
        </>
      )}
      <Toast msg={toast} onClose={() => setToast(null)} />
    </>
  )
}

function OfficeTable({ rows, open, onOpen, total }) {
  return (
    <table>
      <thead><tr><th>#</th><th>Office</th><th>Station ID</th><th className="num">UIDAI</th><th className="num">Portal</th><th className="num">Difference</th><th className="num">Dates differing</th><th>Result</th></tr></thead>
      <tbody>
        {rows.map((r, i) => {
          const v = verdict(r)
          const on = open === r.station_id
          return (
            <Fragment key={r.station_id}>
              <tr className={`click ${on ? 'sel' : ''}`} onClick={() => onOpen(on ? null : r.station_id)}>
                <td>{i + 1}</td>
                <td>
                  <button type="button" className="row-link" aria-expanded={on}><b>{r.office_name}</b></button>
                  <div className="muted small">{r.sub_division}</div>
                </td>
                <td>{r.station_id}</td>
                <td className="num">{n(r.uidai)}</td><td className="num">{n(r.portal)}</td><td className={diffClass(r.diff)}>{signed(r.diff)}</td>
                <td className="num">{r.wrong.length}</td><td className="nowrap"><span className={`pill ${v.tone}`}>{v.text}</span></td>
              </tr>
              {on && (
                <tr><td colSpan={8}>
                  <table>
                    <thead><tr><th>Date</th><th className="num">UIDAI</th><th className="num">Portal</th><th className="num">Difference</th><th>Result</th></tr></thead>
                    <tbody>
                      {r.days.map((d) => (
                        <tr key={d.date}><td className="nowrap">{fmtDate(d.date)}</td><td className="num">{d.uidai}</td><td className="num">{d.entered ? d.portal : '–'}</td><td className={diffClass(d.diff)}>{signed(d.diff)}</td><td>{dayVerdict(d)}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </td></tr>
              )}
            </Fragment>
          )
        })}
        {!rows.length && <tr><td colSpan={8} className="ok-text center-text">Every kit matches on every date.</td></tr>}
      </tbody>
      {rows.length > 0 && (
        <tfoot><tr className="total-row">
          <td colSpan={3}>Total, {rows.length} kits</td><td className="num">{n(total.uidai)}</td><td className="num">{n(total.portal)}</td><td className="num">{signed(total.portal - total.uidai)}</td><td /><td />
        </tr></tfoot>
      )}
    </table>
  )
}

function UidaiUpload({ division, onSaved }) {
  const [file, setFile] = useState(null) // { name, error } or { name, rows, ...parsed }
  const [busy, setBusy] = useState(false)
  const input = useRef(null)

  // A date saved once is never taken again from another report: those dates are left out of `fresh`.
  const withSaved = async (parsed) => {
    if (!parsed.counts?.length) return { ...parsed, saved: [], fresh: [] }
    const have = new Set((await fetchAll(() => supabase.from('aadhar_uidai_counts').select('count_date, station_id')
      .eq('division_id', division.id).gte('count_date', parsed.from).lte('count_date', parsed.to).order('count_date').order('station_id')))
      .map((c) => c.count_date))
    const fresh = parsed.counts.filter((c) => !have.has(c.count_date))
    return { ...parsed, saved: [...have].sort(), fresh, freshTotal: fresh.reduce((a, c) => a + c.total, 0) }
  }
  const choose = async (f) => {
    if (!f) return
    try {
      const rows = await readRows(f)
      setFile({ name: f.name, rows, ...(await withSaved(parseUidai(rows, f.name, division.name))) })
    } catch (e) { setFile({ name: f.name, error: uidaiErr(e) }) }
    if (input.current) input.current.value = ''
  }
  // A file without dates: its counts belong to the date selected here.
  const pickDate = async (date) => {
    const { name, rows } = file
    try {
      setFile({ name, rows, ...(await withSaved(parseUidai(rows, name, division.name, date > todayIST() ? '' : date))) })
    } catch (e) { setFile({ name, rows, error: uidaiErr(e) }) }
  }
  // One request, so either every count is saved or none. Counts already saved are kept as they are.
  const save = async () => {
    setBusy(true)
    const { error } = await supabase.from('aadhar_uidai_counts')
      .upsert(file.fresh.map((c) => ({ ...c, division_id: division.id, file_name: file.name })), { onConflict: 'division_id,station_id,count_date', ignoreDuplicates: true })
    setBusy(false)
    if (error) return setFile({ ...file, saveError: uidaiErr(error) })
    const dates = file.fresh.map((c) => c.count_date).sort()
    onSaved({ from: dates[0], to: dates[dates.length - 1] }); setFile(null)
  }

  return (
    <div className="card">
      <h3><Icon name="upload" size={18} />Upload UIDAI data</h3>
      <p className="muted small">Choose the kit report (Excel or CSV) downloaded from the UIDAI dashboard. In the <b>Kit Date-wise</b> report the dates are read from the file. If the file has <b>no dates</b>, only one total per kit, select the day it is for. A date already saved is not saved again: its counts are kept, also when it is in another report.</p>
      <input ref={input} type="file" accept=".xlsx,.csv" aria-label="Choose the UIDAI report" disabled={busy} onChange={(e) => choose(e.target.files[0])} />
      {file && (
        <div className="subcard">
          <b className="booking-file">{file.name}</b>
          {file.error ? <div className="bad-text small">{file.error}</div> : (
            <>
              {file.undated && (
                <div className="field" style={{ margin: '8px 0' }}>
                  <label htmlFor="uidai-date">No dates in this file. Select the date of these counts</label>
                  <input id="uidai-date" type="date" value={file.date} max={todayIST()} disabled={busy} style={{ maxWidth: 200 }} onChange={(e) => pickDate(e.target.value)} />
                </div>
              )}
              <div className={`small ${file.counts.length ? 'ok-text' : 'muted'}`}>{file.counts.length ? `${rangeLabel(file.from, file.to)}${file.undated ? '' : ' (from the file)'} · ` : ''}{n(file.kits)} kits · total {n(file.total)}</div>
              {file.skipped.length > 0 && <div className="warn-text small">{file.skipped.map(fmtDate).join(', ')}: 0 for every kit, so UIDAI has not published it yet. Not saved.</div>}
              {file.saved?.length > 0 && (
                <div className="warn-text small">
                  {file.fresh.length
                    ? `${file.saved.length} of ${new Set(file.counts.map((c) => c.count_date)).size} dates are already saved (${rangeLabel(file.saved[0], file.saved[file.saved.length - 1])}), so they are left out. ${new Set(file.fresh.map((c) => c.count_date)).size} new dates, total ${n(file.freshTotal)}, will be saved.`
                    : `Every date in this file is already saved (${rangeLabel(file.saved[0], file.saved[file.saved.length - 1])}). Nothing new to save.`}
                </div>
              )}
              {file.saveError && <div className="bad-text small">{file.saveError}</div>}
              <div className="row gap" style={{ marginTop: 8 }}>
                <button className="btn primary" disabled={busy || !file.fresh?.length} onClick={save}>{busy ? 'Saving…' : 'Save and compare'}</button>
                <button className="btn" disabled={busy} onClick={() => setFile(null)}>Cancel</button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}
