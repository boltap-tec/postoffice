import { useEffect, useMemo, useRef, useState, useCallback } from 'react'
import { Link } from 'react-router-dom'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { supabase } from '../supabase'
import { useActiveDivision } from '../hooks'
import { useAuth } from '../auth'
import { ownOffices } from '../spm/offices'
import { fetchAll, errMsg, copyText } from '../utils'
import DivisionPicker from '../components/DivisionPicker'
import Toast from '../components/Toast'
import Icon from '../components/Icon'

// Office map for field visits: find an office, see the nearest ones, and hand over to
// Google Maps for turn-by-turn driving. Offices come from Office Details (Latitude / Longitude).

const TYPES = {
  HPO: { label: 'Head Office', color: '#b3122e', r: 11 },
  SPO: { label: 'Sub Office', color: '#2f6fd0', r: 9 },
  BPO: { label: 'Branch Office', color: '#15803d', r: 6.5 },
  SDO: { label: 'Sub Division', color: '#7c3aed', r: 10 },
  PDN: { label: 'Division Office', color: '#c2410c', r: 11 },
}
const OTHER = { label: 'Other', color: '#64748b', r: 7 }
const look = (t) => TYPES[t] || OTHER

const TILES = {
  street: ['https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap contributors' }],
  satellite: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, attribution: 'Imagery © Esri' }],
}
const TRIP_MAX = 10 // Google Maps link: destination + 9 stops on the way

const navUrl = (o) => `https://www.google.com/maps/dir/?api=1&destination=${o.latitude},${o.longitude}&travelmode=driving`
const placeUrl = (o) => `https://maps.google.com/?q=${o.latitude},${o.longitude}`
const tripUrl = (stops) => {
  const last = stops[stops.length - 1]
  const via = stops.slice(0, -1).map((o) => `${o.latitude},${o.longitude}`).join('|')
  return `${navUrl(last)}${via ? `&waypoints=${encodeURIComponent(via)}` : ''}`
}

// Straight-line distance in km (road distance is usually 20–40% more).
function km(a, b) {
  const R = 6371, rad = Math.PI / 180
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}
const fmtKm = (d) => (d == null ? '' : d < 1 ? `${Math.round(d * 1000)} m` : `${d.toFixed(d < 10 ? 1 : 0)} km`)

export default function OfficeMap() {
  const ctx = useActiveDivision()
  const { divisionId, division } = ctx
  const { spmOffice } = useAuth()
  const [offices, setOffices] = useState([])
  const [loading, setLoading] = useState(false)
  const [q, setQ] = useState('')
  const [sub, setSub] = useState('')
  const [hidden, setHidden] = useState(() => new Set())
  const [selId, setSelId] = useState(null)
  const [me, setMe] = useState(null)
  const [locating, setLocating] = useState(false)
  const [follow, setFollow] = useState(false)
  const [base, setBase] = useState(() => localStorage.getItem('po.map.base') || 'street')
  const [night, setNight] = useState(() => localStorage.getItem('po.map.night') === '1')
  const [tripIds, setTripIds] = useState(() => JSON.parse(localStorage.getItem('po.map.trip') || '[]'))
  const [tab, setTab] = useState('near')
  const [toast, setToast] = useState(null)

  const mapEl = useRef(null)
  const map = useRef(null)
  const tiles = useRef(null)
  const layer = useRef(null)
  const meLayer = useRef(null)
  const watch = useRef(null)
  const fitted = useRef('')

  // ---------- data ----------
  useEffect(() => {
    if (!divisionId) { setOffices([]); return }
    setLoading(true)
    fetchAll(() => supabase.from('offices').select('*').eq('division_id', divisionId).eq('active', true).order('office_name'))
      .then((o) => setOffices(ownOffices(o, spmOffice))).catch((e) => setToast({ type: 'err', text: errMsg(e) })).finally(() => setLoading(false))
  }, [divisionId, spmOffice])

  const located = useMemo(() => offices.filter((o) => o.latitude != null && o.longitude != null && (o.latitude || o.longitude)), [offices])
  const missing = offices.length - located.length
  const byId = useMemo(() => Object.fromEntries(located.map((o) => [o.id, o])), [located])
  const subs = useMemo(() => [...new Set(located.map((o) => o.sub_division))].filter(Boolean).sort(), [located])
  const typeCounts = useMemo(() => {
    const c = {}
    for (const o of located) if (!sub || o.sub_division === sub) c[o.office_type || ''] = (c[o.office_type || ''] || 0) + 1
    return c
  }, [located, sub])
  const shown = useMemo(() => located.filter((o) => (!sub || o.sub_division === sub) && !hidden.has(o.office_type || '')), [located, sub, hidden])
  const dist = useCallback((o) => (me ? km(me, { lat: o.latitude, lng: o.longitude }) : null), [me])
  const sel = selId ? byId[selId] : null
  const trip = tripIds.map((id) => byId[id]).filter(Boolean)

  const results = useMemo(() => {
    const t = q.trim().toLowerCase()
    if (!t) return []
    // Office name starting with the text first, then name containing it, then ID / pincode / S.O / in-charge matches.
    const rank = (o) => {
      const n = o.office_name.toLowerCase()
      if (n.startsWith(t)) return 0
      if (n.includes(t)) return 1
      return `${o.office_id} ${o.office_pincode} ${o.sub_office_name} ${o.office_incharge_name}`.toLowerCase().includes(t) ? 2 : 9
    }
    return located.map((o) => [o, rank(o)]).filter((x) => x[1] < 9).sort((a, b) => a[1] - b[1]).map((x) => x[0]).slice(0, 40)
  }, [q, located])
  const nearest = useMemo(() => {
    const list = shown.map((o) => [o, dist(o)])
    if (me) list.sort((a, b) => a[1] - b[1])
    return list.slice(0, me ? 25 : 0)
  }, [shown, dist, me])

  useEffect(() => { localStorage.setItem('po.map.trip', JSON.stringify(tripIds)) }, [tripIds])

  // ---------- map setup ----------
  useEffect(() => {
    const m = L.map(mapEl.current, { preferCanvas: true, zoomControl: false, tap: true }).setView([11.2, 79.0], 9)
    L.control.zoom({ position: 'bottomright' }).addTo(m)
    L.control.scale({ imperial: false, position: 'bottomleft' }).addTo(m)
    layer.current = L.layerGroup().addTo(m)
    meLayer.current = L.layerGroup().addTo(m)
    m.on('dragstart', () => setFollow(false))
    m.on('zoomend', () => mapEl.current?.classList.toggle('show-labels', m.getZoom() >= 13))
    map.current = m
    const ro = new ResizeObserver(() => m.invalidateSize())
    ro.observe(mapEl.current)
    return () => { ro.disconnect(); m.remove(); map.current = null }
  }, [])

  useEffect(() => {
    const m = map.current
    if (tiles.current) m.removeLayer(tiles.current)
    tiles.current = L.tileLayer(...TILES[base]).addTo(m)
    localStorage.setItem('po.map.base', base)
  }, [base])
  useEffect(() => { localStorage.setItem('po.map.night', night ? '1' : '0') }, [night])

  // Draw office markers.
  useEffect(() => {
    const g = layer.current
    g.clearLayers()
    const inTrip = new Map(tripIds.map((id, i) => [id, i + 1]))
    for (const o of shown) {
      const lk = look(o.office_type)
      const isSel = o.id === selId
      const stop = inTrip.get(o.id)
      const mk = L.circleMarker([o.latitude, o.longitude], {
        radius: isSel ? lk.r + 5 : lk.r, color: isSel ? '#111827' : stop ? '#f4b324' : '#fff', weight: isSel || stop ? 4 : 2,
        fillColor: lk.color, fillOpacity: 0.95,
      })
      mk.bindTooltip(stop ? `${stop}. ${o.office_name}` : o.office_name, {
        permanent: true, direction: 'right', offset: [lk.r + 2, 0],
        className: `office-label${o.office_type === 'BPO' && !stop && !isSel ? ' minor' : ''}${isSel ? ' sel' : ''}`,
      })
      mk.on('click', () => { setSelId(o.id); setTab('near') })
      g.addLayer(mk)
    }
    // Fit to the division once, when its offices first arrive.
    const key = `${divisionId}:${located.length}`
    if (located.length && fitted.current !== key) {
      fitted.current = key
      map.current.fitBounds(L.latLngBounds(located.map((o) => [o.latitude, o.longitude])), { padding: [30, 30] })
    }
  }, [shown, selId, tripIds, located, divisionId])

  // Draw my location.
  useEffect(() => {
    const g = meLayer.current
    g.clearLayers()
    if (!me) return
    if (me.acc < 2000) L.circle([me.lat, me.lng], { radius: me.acc, color: '#2563eb', weight: 1, fillOpacity: 0.08 }).addTo(g)
    L.circleMarker([me.lat, me.lng], { radius: 9, color: '#fff', weight: 3, fillColor: '#2563eb', fillOpacity: 1 }).addTo(g)
      .bindTooltip('You are here', { direction: 'top', offset: [0, -10] })
    if (follow) map.current.setView([me.lat, me.lng], Math.max(map.current.getZoom(), 14), { animate: true })
  }, [me, follow])

  useEffect(() => () => { if (watch.current != null) navigator.geolocation.clearWatch(watch.current) }, [])

  // ---------- actions ----------
  const locate = () => {
    if (!navigator.geolocation) return setToast({ type: 'err', text: 'Location is not available on this device' })
    if (me) { setFollow(true); map.current.setView([me.lat, me.lng], Math.max(map.current.getZoom(), 14)); return }
    setLocating(true)
    let first = true
    watch.current = navigator.geolocation.watchPosition(
      (p) => {
        setMe({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy })
        setLocating(false)
        if (first) { first = false; setFollow(true); setTab('near') }
      },
      (e) => {
        setLocating(false)
        setToast({ type: 'err', text: e.code === 1 ? 'Location permission denied. Allow location for this site in the browser settings.' : 'Could not get your location. Turn on GPS and try again.' })
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 },
    )
  }
  const focus = (o, zoom = 15) => {
    setSelId(o.id)
    setFollow(false)
    map.current.flyTo([o.latitude, o.longitude], Math.max(map.current.getZoom(), zoom), { duration: 0.6 })
    if (window.innerWidth < 900) mapEl.current.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
  const toggleType = (t) => setHidden((h) => { const n = new Set(h); n.has(t) ? n.delete(t) : n.add(t); return n })
  const toggleTrip = (o) => setTripIds((ids) => {
    if (ids.includes(o.id)) return ids.filter((i) => i !== o.id)
    if (ids.length >= TRIP_MAX) { setToast({ type: 'err', text: `A Google Maps trip can have up to ${TRIP_MAX} stops` }); return ids }
    return [...ids, o.id]
  })
  const moveStop = (i, d) => setTripIds((ids) => { const n = [...ids]; [n[i], n[i + d]] = [n[i + d], n[i]]; return n })
  const sortTripByDistance = () => {
    // Nearest-next ordering from where you are (or from the first stop).
    let from = me || (trip[0] && { lat: trip[0].latitude, lng: trip[0].longitude })
    if (!from) return
    const left = [...trip], out = []
    while (left.length) {
      left.sort((a, b) => km(from, { lat: a.latitude, lng: a.longitude }) - km(from, { lat: b.latitude, lng: b.longitude }))
      const nx = left.shift(); out.push(nx.id); from = { lat: nx.latitude, lng: nx.longitude }
    }
    setTripIds(out)
  }
  const share = (o) => `${o.office_name} (${o.office_type})\n${o.office_address || ''}${o.office_pincode ? ` - ${o.office_pincode}` : ''}\n${placeUrl(o)}`

  return (
    <div className={`map-page${night ? ' night' : ''}`}>
      <div className="map-head">
        <h2><Icon name="map" size={22} />Office Map</h2>
        <DivisionPicker ctx={ctx} />
      </div>

      <div className="map-toolbar card">
        <div className="map-search">
          <Icon name="pin" size={18} />
          <input value={q} onChange={(e) => { setQ(e.target.value); setTab('search') }} placeholder="Search office, ID, pincode, S.O…" enterKeyHint="search"
            onKeyDown={(e) => { if (e.key === 'Enter' && results[0]) { focus(results[0]); setQ('') } }} />
          {q && <button className="icon-btn" onClick={() => setQ('')} title="Clear"><Icon name="close" size={16} /></button>}
        </div>
        <select value={sub} onChange={(e) => setSub(e.target.value)}>
          <option value="">All sub divisions</option>
          {subs.map((s) => <option key={s}>{s}</option>)}
        </select>
        <div className="map-actions">
          <button className={`btn big ${me ? 'primary' : ''}`} onClick={locate} disabled={locating}>
            <Icon name="locate" size={18} />{locating ? 'Finding…' : me ? (follow ? 'Following' : 'My location') : 'Near me'}
          </button>
          <div className="seg">
            <button className={base === 'street' ? 'on' : ''} onClick={() => setBase('street')}>Road</button>
            <button className={base === 'satellite' ? 'on' : ''} onClick={() => setBase('satellite')}>Satellite</button>
          </div>
          <button className={`btn ${night ? 'primary' : ''}`} onClick={() => setNight(!night)} title="Darker map for night driving">Night</button>
        </div>
        <div className="map-legend">
          {Object.entries(typeCounts).sort((a, b) => look(a[0]).r < look(b[0]).r ? 1 : -1).map(([t, n]) => (
            <button key={t} className={`legend-chip${hidden.has(t) ? ' off' : ''}`} onClick={() => toggleType(t)} title="Show / hide">
              <span className="dot" style={{ background: look(t).color }} />{t || 'Other'} <b>{n}</b>
            </button>
          ))}
        </div>
      </div>

      <div className="map-body">
        <div className="map-canvas-wrap">
          <div ref={mapEl} className="map-canvas" />
          {loading && <div className="map-overlay"><span className="spinner" />Loading offices…</div>}
          {!divisionId && <div className="map-overlay">Select a division to see its offices</div>}
          {divisionId && !loading && offices.length > 0 && !located.length && (
            <div className="map-overlay">No office has a location yet. Add Latitude / Longitude in <Link to="/offices">Office Details</Link>.</div>
          )}
          {me && !follow && (
            <button className="map-float" onClick={() => { setFollow(true); map.current.setView([me.lat, me.lng], Math.max(map.current.getZoom(), 14)) }}>
              <Icon name="locate" size={18} />Re-centre
            </button>
          )}
        </div>

        <aside className="map-panel">
          {sel && (
            <div className="office-card">
              <div className="row" style={{ alignItems: 'flex-start', gap: 10 }}>
                <span className="type-pill" style={{ background: look(sel.office_type).color }}>{sel.office_type || '—'}</span>
                <div className="grow">
                  <div className="office-card-name">{sel.office_name}</div>
                  <div className="muted small">{sel.office_id} · {look(sel.office_type).label}{me && ` · ${fmtKm(dist(sel))} away`}</div>
                </div>
                <button className="icon-btn" onClick={() => setSelId(null)} title="Close"><Icon name="close" size={18} /></button>
              </div>
              <a className="btn primary huge" href={navUrl(sel)} target="_blank" rel="noreferrer"><Icon name="nav" size={22} />Navigate</a>
              <div className="office-card-btns">
                {sel.office_incharge_mobile && <a className="btn big" href={`tel:${sel.office_incharge_mobile}`}><Icon name="phone" size={18} />Call</a>}
                <button className={`btn big ${tripIds.includes(sel.id) ? 'primary' : ''}`} onClick={() => toggleTrip(sel)}>
                  <Icon name="route" size={18} />{tripIds.includes(sel.id) ? 'In trip' : 'Add to trip'}
                </button>
                <a className="btn big c-wa" href={`https://wa.me/?text=${encodeURIComponent(share(sel))}`} target="_blank" rel="noreferrer">Share</a>
              </div>
              <dl className="office-facts">
                {sel.office_type === 'BPO' && sel.sub_office_name && <><dt>Account S.O</dt><dd>{sel.sub_office_name}</dd></>}
                <dt>Sub Division</dt><dd>{sel.sub_division || '—'}</dd>
                <dt>In-charge</dt><dd>{[sel.office_incharge_designation, sel.office_incharge_name].filter(Boolean).join(' – ') || '—'}</dd>
                {sel.office_incharge_mobile && <><dt>Mobile</dt><dd><a href={`tel:${sel.office_incharge_mobile}`}>{sel.office_incharge_mobile}</a></dd></>}
                <dt>Address</dt><dd>{sel.office_address || '—'}{sel.office_pincode && ` – ${sel.office_pincode}`}</dd>
                <dt>Location</dt><dd>
                  <button className="linkish" onClick={async () => { await copyText(`${sel.latitude}, ${sel.longitude}`); setToast({ text: 'Location copied' }) }}>
                    {Number(sel.latitude).toFixed(5)}, {Number(sel.longitude).toFixed(5)}
                  </button>
                </dd>
              </dl>
            </div>
          )}

          <div className="seg wide">
            <button className={tab === 'near' ? 'on' : ''} onClick={() => setTab('near')}>Nearby</button>
            <button className={tab === 'search' ? 'on' : ''} onClick={() => setTab('search')}>Search{q && ` (${results.length})`}</button>
            <button className={tab === 'trip' ? 'on' : ''} onClick={() => setTab('trip')}>Trip{trip.length ? ` (${trip.length})` : ''}</button>
          </div>

          {tab === 'near' && (me ? (
            <ul className="office-list">
              {nearest.map(([o, d]) => <OfficeRow key={o.id} o={o} d={d} on={o.id === selId} onPick={focus} />)}
            </ul>
          ) : (
            <div className="map-hint">
              <p>Tap <b>Near me</b> to list the closest offices with distance, and follow your position while driving.</p>
              <p className="muted small">{shown.length} offices on the map{missing > 0 && ` · ${missing} without location`}. Tap a dot for details and <b>Navigate</b> to open Google Maps.</p>
            </div>
          ))}

          {tab === 'search' && (
            q.trim() ? (
              <ul className="office-list">
                {results.map((o) => <OfficeRow key={o.id} o={o} d={dist(o)} on={o.id === selId} onPick={(x) => { focus(x) }} />)}
                {!results.length && <li className="muted small" style={{ padding: 12 }}>No office matches “{q}”.</li>}
              </ul>
            ) : <div className="map-hint muted">Type an office name, ID, pincode or S.O in the search box.</div>
          )}

          {tab === 'trip' && (
            <div>
              {!trip.length && <div className="map-hint muted">Plan a visit: open an office and tap <b>Add to trip</b> (up to {TRIP_MAX} stops). Then start it in Google Maps for turn-by-turn directions through every stop.</div>}
              {trip.length > 0 && (
                <>
                  <ol className="office-list trip">
                    {trip.map((o, i) => (
                      <li key={o.id} className={o.id === selId ? 'on' : ''}>
                        <span className="stop-no">{i + 1}</span>
                        <button className="grow linkish left" onClick={() => focus(o)}>
                          <b>{o.office_name}</b>
                          <span className="muted small">{o.office_type} · {o.sub_division}{i > 0 && ` · ${fmtKm(km({ lat: trip[i - 1].latitude, lng: trip[i - 1].longitude }, { lat: o.latitude, lng: o.longitude }))} from prev.`}</span>
                        </button>
                        <span className="nowrap">
                          <button className="icon-btn" disabled={!i} onClick={() => moveStop(i, -1)} title="Move up">▲</button>
                          <button className="icon-btn" disabled={i === trip.length - 1} onClick={() => moveStop(i, 1)} title="Move down">▼</button>
                          <button className="icon-btn" onClick={() => toggleTrip(o)} title="Remove"><Icon name="close" size={15} /></button>
                        </span>
                      </li>
                    ))}
                  </ol>
                  <a className="btn primary huge" href={tripUrl(trip)} target="_blank" rel="noreferrer"><Icon name="nav" size={22} />Start trip in Google Maps</a>
                  <div className="row gap wrap" style={{ marginTop: 8 }}>
                    <button className="btn" onClick={sortTripByDistance} disabled={trip.length < 2}>Order by shortest hops</button>
                    <button className="btn" onClick={() => { if (window.confirm('Clear all trip stops?')) setTripIds([]) }}>Clear trip</button>
                  </div>
                  <p className="muted small">The trip starts from your current location. Distances here are straight-line; Google Maps shows the road distance.</p>
                </>
              )}
            </div>
          )}
        </aside>
      </div>
      {division && missing > 0 && <p className="muted small no-print">{missing} {division.name} office(s) have no Latitude / Longitude and are not on the map — add them in <Link to="/offices">Office Details</Link>.</p>}
      <Toast msg={toast} onClose={() => setToast(null)} />
    </div>
  )
}

function OfficeRow({ o, d, on, onPick }) {
  return (
    <li className={on ? 'on' : ''}>
      <span className="dot" style={{ background: look(o.office_type).color }} />
      <button className="grow linkish left" onClick={() => onPick(o)}>
        <b>{o.office_name}</b>
        <span className="muted small">{o.office_type}{o.office_type === 'BPO' && o.sub_office_name ? ` · ${o.sub_office_name}` : ''}</span>
      </button>
      {d != null && <span className="dist">{fmtKm(d)}</span>}
      <a className="icon-btn nav" href={navUrl(o)} target="_blank" rel="noreferrer" title="Navigate"><Icon name="nav" size={18} /></a>
    </li>
  )
}
