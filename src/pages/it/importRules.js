// How names in the old AppSheet sheet are matched to the portal's own lists.
// Plain JS with no imports, so the same rules can be used by the import screen and by scripts.

export const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')

// Sheet name -> office name in Office Details, where the spelling differs (Karur Division).
export const OFFICE_ALIASES = {
  'Do': 'Karur Division',
  'Kulithalai HO': 'Kulittalai H.O',
  'Kulithalai Sub Division': 'Kulittalai Sub Division',
  'Kagtithapuram S.O': 'Kagithapuram S.O',
  'Karur DO': 'Karur Division',
  'WCTC': 'WCTC Karur',
  'Karur_LPC': 'LPC Karur',
  'Pallapatti SO': 'Pallapatti S.O (Karur)',
  'Pallapatti Bazaar': 'Pallapatti Bazaar S.O',
  'Aravakurichi Sub div': 'Aravakurichi Sub Division',
  'D idayapatti': 'D.Idayapatti B.O',
  'pugalur sf': 'Pugalur Sugar Factory S.O',
}

// Test rows left in the sheet; never imported.
export const isTestName = (s) => /^test\d*$/i.test(String(s ?? '').trim())

const officeKey = (s) => norm(s).replace(/(spo|bpo|hpo|so|bo|ho|po)$/, '')

// offices: [{ id, office_name }]. Returns name -> { office_ref, office_name } and the names that did not match.
export function officeMatcher(offices) {
  const exact = {}
  const loose = {}
  offices.forEach((o) => { exact[norm(o.office_name)] = o; loose[officeKey(o.office_name)] ||= o })
  const aliases = Object.fromEntries(Object.entries(OFFICE_ALIASES).map(([k, v]) => [norm(k), norm(v)]))
  const unmatched = new Set()
  const match = (name) => {
    const n = String(name ?? '').trim()
    if (!n) return { office_ref: null, office_name: '' }
    const o = exact[aliases[norm(n)] || norm(n)] || loose[officeKey(n)]
    if (!o) unmatched.add(n)
    return { office_ref: o?.id || null, office_name: o?.office_name || n }
  }
  return { match, unmatched }
}

// One spelling per value: MONITOR / moniTOR / Monitor -> the master list's spelling ("Monitor"),
// "Not Working" -> "Not_Working". Values not in the master list keep their first spelling.
export function canonicalizer(masterList) {
  const m = {}
  masterList.filter(Boolean).forEach((v) => { m[norm(v)] ||= String(v).trim() })
  return (v) => {
    const s = String(v ?? '').trim()
    if (!s) return ''
    return (m[norm(s)] ||= s)
  }
}

// Asset locations that are stock rooms rather than offices (e.g. In_Stock_DO, DO_ TRANSIT_STOCK).
export const isStockPlace = (name) => /stock/i.test(name || '') && !/condemn/i.test(name || '')

// Serial numbers typed by hand: ignore case, spaces and dots, and treat l/I and O/0 alike.
export const serialKey = (s) => norm(s).replace(/l/g, 'i').replace(/o/g, '0')

// Give a repeated asset ID a suffix (-2, -3…) so two different assets are not merged into one.
export function uniqueCodes(assets) {
  const seen = {}
  return assets.map((a) => {
    const n = (seen[a.asset_code] = (seen[a.asset_code] || 0) + 1)
    return n === 1 ? a : { ...a, asset_code: `${a.asset_code}-${n}` }
  })
}

// Find an asset for a history row: by its old ID, else by serial number when only one asset has it.
export function assetFinder(assets) {
  const byCode = Object.fromEntries(assets.map((a) => [a.asset_code, a.id]))
  const bySerial = {}
  assets.forEach((a) => { const k = serialKey(a.serial_no); if (k) (bySerial[k] ||= []).push(a.id) })
  return (code, serial) => {
    if (code && byCode[String(code).trim()]) return byCode[String(code).trim()]
    const hits = bySerial[serialKey(serial)]
    return hits && hits.length === 1 ? hits[0] : null
  }
}

// Service / refill rows whose asset is no longer in Inventory_Details (old, removed equipment).
// Their history is kept by adding each one as an Archived asset (counted as condemned).
export const ARCHIVE_PLACE = 'Archived (old service records)'
export const ARCHIVE_STATUS = 'Archived'
export function archivedAssets(rows, findAsset, pick, divisionId) {
  const out = new Map()
  rows.forEach((r) => {
    const serial = pick(r, 'Serial_Number')
    if (!serial || /^test/i.test(pick(r, 'ID')) || findAsset(pick(r, 'ID'), serial)) return
    const k = serialKey(serial)
    if (!out.has(k)) {
      out.set(k, {
        division_id: divisionId, asset_code: `ARCH-${serial}`, office_ref: null, office_name: ARCHIVE_PLACE,
        category: pick(r, 'Category'), make: pick(r, 'Make'), model: pick(r, 'Model'), serial_no: serial, status: ARCHIVE_STATUS,
        remarks: 'Not in Inventory_Details any more; added so its old service / refill history is kept.',
      })
    }
  })
  return [...out.values()]
}
