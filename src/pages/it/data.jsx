import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../../supabase'
import { fetchAll, todayIST } from '../../utils'
import { norm } from '../../excel'
import { isStockPlace } from './importRules'

export const WORKING_OPTS = ['Working', 'Not_Working']
export const KIT_OPTS = ['Working', 'Not_Working', 'Spare']
export const NSP_OPTS = ['Working', 'Not_Working', 'Not_Available']
export const STATUS_KINDS = [
  ['working', 'Working'], ['faulty', 'Faulty / under repair'], ['stock', 'In stock / spare'],
  ['condemned', 'Condemned / written off'], ['other', 'Other'],
]
export const CPU_FIELDS = [['processor', 'Processor'], ['ram', 'RAM'], ['hard_disk', 'Hard disk'], ['os', 'OS'], ['mac_address', 'MAC address'], ['ip_config', 'IP config']]

const ASSET_COLS = 'id, asset_code, office_ref, office_name, category, branch, make, model, serial_no, status, cost, supply_date, install_date, warranty_period, amc, remarks, updated_at'

// Master lists and assets for an IT screen. Only loads what is asked for.
export function useIt(divisionId, want = ['offices', 'categories', 'statuses']) {
  const [data, setData] = useState({ offices: [], categories: [], statuses: [], assets: [], loaded: false, error: null })
  const key = want.join(',')
  const reload = useCallback(async () => {
    if (!divisionId) return
    const q = {
      offices: () => supabase.from('offices').select('id, office_id, office_name, office_type, sub_division, active').eq('division_id', divisionId).order('office_name'),
      categories: () => supabase.from('it_categories').select('id, name').eq('division_id', divisionId).order('name'),
      statuses: () => supabase.from('it_statuses').select('id, name, kind').eq('division_id', divisionId).order('name'),
      assets: () => supabase.from('it_assets').select(ASSET_COLS).eq('division_id', divisionId).order('asset_code'),
    }
    try {
      const out = {}
      await Promise.all(want.map(async (k) => { out[k] = await fetchAll(q[k]) }))
      setData({ offices: [], categories: [], statuses: [], assets: [], ...out, loaded: true, error: null })
    } catch (e) { setData((d) => ({ ...d, loaded: true, error: e })) }
  }, [divisionId, key])
  useEffect(() => { reload() }, [reload])
  return { ...data, reload }
}

// Office name to show for an asset / record: the linked office, else the name kept from the sheet.
export function officeOf(row, officesById) {
  const o = row.office_ref && officesById[row.office_ref]
  return o ? o.office_name : row.office_name || ''
}

export const byId = (rows) => Object.fromEntries((rows || []).map((r) => [r.id, r]))

// status name -> kind ('working' | 'faulty' | 'stock' | 'condemned' | 'other')
export function statusKinds(statuses) {
  const m = Object.fromEntries((statuses || []).map((s) => [norm(s.name), s.kind]))
  return (name) => m[norm(name)] || guessKind(name)
}
// Condition of one asset: an asset sitting in a stock room counts as stock unless it is faulty or condemned.
export function assetKinder(statuses) {
  const kind = statusKinds(statuses)
  return (status, place) => {
    const k = kind(status)
    return isStockPlace(place) && (k === 'working' || k === 'other') ? 'stock' : k
  }
}

export function guessKind(name) {
  const n = norm(name)
  if (!n) return 'other'
  if (/stock|spare|buffer/.test(n)) return 'stock'
  if (/condemn|scrap|writ|dispos|obsolete/.test(n)) return 'condemned'
  if (/not|repair|fault|dead|defect|damage|out|service/.test(n)) return 'faulty'
  if (/work|ok|good|use|running/.test(n)) return 'working'
  return 'other'
}
export const KIND_PILL = { working: 'ok', faulty: 'bad', stock: 'info', condemned: 'grey', other: 'grey' }

export function StatusPill({ value, kind }) {
  if (!value) return <span className="muted">—</span>
  return <span className={`pill ${KIND_PILL[kind] || 'grey'}`}>{String(value).replace(/_/g, ' ')}</span>
}

export function okPill(v) {
  const s = String(v || '')
  const cls = /^not[_ ]?working/i.test(s) ? 'bad' : /^working/i.test(s) ? 'ok' : 'grey'
  return <span className={`pill ${cls}`}>{s ? s.replace(/_/g, ' ') : '—'}</span>
}

export function assetLabel(a) {
  return [a.serial_no || a.asset_code, a.category, a.make, a.model].filter(Boolean).join(' · ')
}

export function makeAssetCode({ serial_no, category, make }) {
  return [serial_no, category, make].map((s) => String(s || '').trim()).filter(Boolean).join('-')
}

// Record that an office's inventory was updated today (drives the Update tracker and the dashboard).
export async function touchOffice(divisionId, officeName, officeRef = null) {
  if (!officeName) return
  await supabase.from('it_office_updates').upsert({ division_id: divisionId, office_name: officeName, office_ref: officeRef, last_updated: todayIST() })
}

export const daysSince = (iso) => (iso ? Math.floor((Date.parse(todayIST()) - Date.parse(iso.slice(0, 10))) / 86400000) : null)
