import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../../supabase'
import { useActiveDivision } from '../../hooks'
import { useCanEdit } from '../../auth'
import { fetchAll, fmtDate } from '../../utils'
import DivisionPicker from '../../components/DivisionPicker'
import { rangeLabel } from '../../components/AadharPerf'
import Toast from '../../components/Toast'
import Icon from '../../components/Icon'
import {
  GROUPS, matches, filterLabel, coverage, joinDays, daysBetween, addDays, monthOf, prevMonthOf, monthName,
  officeLines, productLines, subLines,
} from '../../booking'
import { BookingHead, loadUploads, bookingErr } from './parts'
import { Overview, Products, Offices, NilLow } from './views'

// Chosen dates and product stay while moving between the tabs.
const KEY = 'po.booking'
function readSaved() {
  try { return JSON.parse(sessionStorage.getItem(KEY)) || {} } catch { return {} }
}

export default function Booking({ view }) {
  const ctx = useActiveDivision()
  const { divisionId, division } = ctx
  const canEdit = useCanEdit()
  const [pick, setPick] = useState(readSaved)
  const [base, setBase] = useState(null) // { divisionId, uploads, master }
  const [data, setData] = useState(null) // { key, totals, before, trend }
  const [error, setError] = useState('')
  const [toast, setToast] = useState(null)

  const set = (p) => setPick((old) => {
    const next = { ...old, ...p }
    sessionStorage.setItem(KEY, JSON.stringify(next))
    return next
  })

  useEffect(() => {
    let live = true
    setBase(null); setError('')
    if (!divisionId) return
    Promise.all([
      loadUploads(divisionId),
      fetchAll(() => supabase.from('offices').select('office_id, office_name, office_type, sub_division').eq('division_id', divisionId).order('office_id')),
    ]).then(([uploads, master]) => { if (live) setBase({ divisionId, uploads, master }) })
      .catch((e) => { if (live) setError(bookingErr(e)) })
    return () => { live = false }
  }, [divisionId])

  const uploads = base?.divisionId === divisionId ? base.uploads : null
  const lastDay = uploads?.reduce((a, u) => (u.to_date > a ? u.to_date : a), '') || ''
  const [defFrom, defTo] = lastDay ? monthOf(lastDay) : ['', '']
  const from = pick.from || defFrom
  const to = pick.to || defTo
  const filter = pick.product || 'all'
  const money = pick.money === 'postage' ? 'postage' : 'total_amount'
  const [pFrom, pTo] = from ? prevMonthOf(from) : ['', '']
  const key = uploads?.length && from && to ? `${divisionId}|${from}|${to}` : ''

  useEffect(() => {
    if (!key) return
    let live = true
    const args = (f, t) => ({ p_division: divisionId, p_from: f, p_to: t })
    const totals = (f, t) => fetchAll(() => supabase.rpc('booking_totals', args(f, t)).order('office_id').order('product'))
    const trend = fetchAll(() => supabase.rpc('booking_trend', args(pFrom, to)).order('upload_id').order('product'))
    setError('')
    Promise.all([totals(from, to), totals(pFrom, pTo), trend])
      .then(([now, before, t]) => { if (live) setData({ key, totals: now, before, trend: t }) })
      .catch((e) => { if (live) setError(bookingErr(e)) })
    return () => { live = false }
  }, [key])

  const r = useMemo(() => {
    if (!key || data?.key !== key) return null
    const cov = coverage(uploads, from, to, lastDay)
    const prev = coverage(uploads, pFrom, pTo, pTo)
    const offices = officeLines(base.master, data.totals, data.before, filter, money, cov.days, prev.days)
    const trend = uploads.filter((u) => u.from_date >= pFrom && u.to_date <= to).map((u) => {
      const rows = data.trend.filter((t) => t.upload_id === u.id && matches(filter, t.product))
      const total = (k) => rows.reduce((a, t) => a + Number(t[k]), 0)
      return { id: u.id, from: u.from_date, to: u.to_date, days: daysBetween(u.from_date, u.to_date), articles: total('articles'), amount: total(money) }
    })
    return { cov, prev, offices, trend, subs: subLines(offices), products: productLines(data.totals, data.before, filter, money, cov.days, prev.days) }
  }, [key, data, uploads, base, filter, money])

  const months = [...new Set((uploads || []).flatMap((u) => [u.from_date.slice(0, 7), u.to_date.slice(0, 7)]))].sort().reverse()
  const names = [...new Set([...(data?.trend || []).map((t) => t.product), ...(filter.startsWith('p:') ? [filter.slice(2)] : [])])].sort()
  const fullMonth = !!from && monthOf(from)[0] === from && monthOf(from)[1] === to
  const listed = fullMonth && months.includes(from.slice(0, 7))
  const oneDay = uploads?.filter((u) => u.from_date === u.to_date).pop()
  const title = `${filterLabel(filter)}, ${rangeLabel(from, to)}`
  // Heading and notes of the report images.
  const img = {
    division: division?.name, sub: title,
    foot: r && [
      `Figures cover ${r.cov.days} day${r.cov.days === 1 ? '' : 's'}.`,
      r.cov.missing.length > 0 && `Not uploaded yet: ${joinDays(r.cov.missing).join(', ')}.`,
      r.cov.across.length > 0 && `Left out: ${r.cov.across.map((u) => rangeLabel(u.from_date, u.to_date)).join(', ')}.`,
      r.prev.days > 0 && view !== 'nil' && `Change compares the average per day with ${monthName(pFrom)}.`,
    ].filter(Boolean).join(' '),
  }
  const file = (what) => `booking_${what}_${division?.slug}_${from}_to_${to}.csv`

  const body = () => {
    if (error) return <div className="error">{error}</div>
    if (!divisionId) return <p className="muted">Select a division.</p>
    if (!uploads) return <p className="muted">Loading…</p>
    if (!uploads.length) return <div className="card">No booking data yet. {canEdit ? <Link to="/booking/upload">Upload the first file</Link> : 'Ask a user with Edit access to upload it.'}</div>
    if (!r) return <p className="muted">Loading…</p>
    return (
      <>
        <Coverage cov={r.cov} />
        {!r.cov.days ? <div className="card">No booking data for {rangeLabel(from, to)}.</div> : (
          <>
            {view === 'overview' && <Overview r={r} img={img} file={file('overview')} />}
            {view === 'products' && <Products r={r} title={title} file={file('products')} img={img} />}
            {view === 'offices' && <Offices r={r} title={title} file={file('offices')} img={img} />}
            {view === 'nil' && <NilLow r={r} title={title} file={file('nil_low')} img={img} division={division} onToast={setToast} />}
            <p className="muted small">
              {r.prev.days ? `Change compares the average per day with ${monthName(pFrom)} (${r.prev.days} days of data), so a part month can be compared with a full month.` : `No data for ${monthName(pFrom)}, so change is not shown.`}
              {' '}Averages count every calendar day, including Sundays and holidays.
            </p>
          </>
        )}
      </>
    )
  }

  return (
    <>
      <BookingHead sub="Articles booked and revenue by product, sub division and office" chips={[division?.name, from && (fullMonth ? monthName(from) : rangeLabel(from, to)), filterLabel(filter)]} />
      <div className="card row wrap gap filter-card no-print booking-filter">
        <DivisionPicker ctx={ctx} />
        {uploads?.length > 0 && (
          <>
            <div className="field">
              <label htmlFor="bk-month">Month</label>
              <select id="bk-month" value={listed ? from.slice(0, 7) : ''} onChange={(e) => { const [f, t] = monthOf(`${e.target.value}-01`); set({ from: f, to: t }) }}>
                {!listed && <option value="" disabled>Other dates</option>}
                {months.map((m) => <option key={m} value={m}>{monthName(`${m}-01`)}</option>)}
              </select>
            </div>
            <div className="field">
              <label htmlFor="bk-from">From</label>
              <input id="bk-from" type="date" value={from} onChange={(e) => { const v = e.target.value; if (v) set({ from: v, to: v > to ? v : to }) }} />
            </div>
            <div className="field">
              <label htmlFor="bk-to">To</label>
              <input id="bk-to" type="date" value={to} onChange={(e) => { const v = e.target.value; if (v) set({ to: v, from: v < from ? v : from }) }} />
            </div>
            {oneDay && <button className="btn" onClick={() => set({ from: oneDay.from_date, to: oneDay.to_date })}>Latest day ({fmtDate(oneDay.from_date)})</button>}
            <div className="field">
              <label htmlFor="bk-product">Product</label>
              <select id="bk-product" value={filter} onChange={(e) => set({ product: e.target.value })}>
                {GROUPS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                <optgroup label="Single product">{names.map((p) => <option key={p} value={`p:${p}`}>{p}</option>)}</optgroup>
              </select>
            </div>
            <div className="field">
              <label htmlFor="bk-money">Revenue</label>
              <select id="bk-money" value={money} onChange={(e) => set({ money: e.target.value })}>
                <option value="total_amount">Total amount</option><option value="postage">Postage only</option>
              </select>
            </div>
          </>
        )}
      </div>
      {body()}
      <Toast msg={toast} onClose={() => setToast(null)} />
    </>
  )
}

// Says exactly which days the figures stand for.
function Coverage({ cov }) {
  const days = []
  for (const u of cov.used) for (let d = u.from_date; d <= u.to_date; d = addDays(d, 1)) days.push(d)
  return (
    <>
      <p className="muted small booking-cover"><Icon name="calendar" size={15} /><span>Figures cover <b>{cov.days} day{cov.days === 1 ? '' : 's'}</b>{days.length > 0 && `: ${joinDays(days).join(', ')}`}</span></p>
      {cov.missing.length > 0 && <div className="error warn">Not uploaded yet: {joinDays(cov.missing).join(', ')}</div>}
      {cov.across.length > 0 && <div className="error warn">Left out: {cov.across.map((u) => rangeLabel(u.from_date, u.to_date)).join(', ')}. That file is one total for all its days, so part of it cannot be shown. Widen the dates to include it.</div>}
    </>
  )
}
