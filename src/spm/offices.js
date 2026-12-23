// The S.O / H.O and its B.Os, always taken from Office Details.
const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase()
const COLS = 'id, division_id, office_id, office_name, office_type, sub_office_name, sub_division, office_incharge_name, facility_id, finacle_name'

const check = ({ data, error }) => {
  if (error) throw new Error(/facility_id|finacle_name/.test(error.message) ? 'The SPM module is not set up yet: run supabase/spm.sql once in Supabase' : error.message)
  return data
}
// Office Details and Map: an SPM sees only their own office and its B.Os (officeId from useAuth().spmOffice).
export function ownOffices(list, officeId) {
  if (officeId === undefined) return list
  const own = list.find((o) => o.id === officeId)
  return own ? list.filter((o) => o === own || (o.office_type === 'BPO' && same(o.sub_office_name, own.office_name))) : []
}
export async function subOffices(supabase, divisionId) {
  return check(await supabase.from('offices').select(COLS).eq('division_id', divisionId).eq('active', true).in('office_type', ['SPO', 'HPO']).order('office_name'))
}
export async function officeWithBos(supabase, officeId) {
  const office = check(await supabase.from('offices').select(COLS).eq('id', officeId).single())
  const all = check(await supabase.from('offices').select(COLS).eq('division_id', office.division_id).eq('active', true).eq('office_type', 'BPO').order('office_name').limit(1000))
  return { ...office, bos: all.filter((b) => same(b.sub_office_name, office.office_name)) }
}

const base = (s) => String(s || '').toLowerCase().replace(/\b[bs]\.?\s?o\b\.?/g, '').replace(/[^a-z0-9]/g, '')

// Works out the office of a transaction (Facility ID) or an account (B.O name in the bank file).
export function officeFinder(office) {
  const all = [office, ...office.bos]
  const byFacility = Object.fromEntries(all.filter((o) => o.facility_id).map((o) => [o.facility_id.toUpperCase(), o.office_name]))
  const cache = {}
  const byName = (name) => {
    if (!name) return office.office_name // no B.O name: the account is at the S.O itself
    return (cache[name] ??= (() => {
      const exact = all.find((o) => same(o.finacle_name, name) || same(o.office_name, name))
      if (exact) return exact.office_name
      // The bank writes "<B.O> <S.O> B.O": take the only B.O whose name it starts with (longest first).
      const n = base(name)
      const hits = office.bos.filter((b) => base(b.office_name) && n.startsWith(base(b.office_name))).sort((x, y) => base(y.office_name).length - base(x.office_name).length)
      return hits.length && (hits.length === 1 || base(hits[0].office_name).length > base(hits[1].office_name).length) ? hits[0].office_name : ''
    })())
  }
  return { byFacility: (f) => byFacility[f] || '', byName }
}

// Facility IDs seen in the files that no office has yet, with the B.O most of its accounts belong to.
export function suggestCodes(office, store) {
  const find = officeFinder(office), seen = {}
  for (const r of [...store.list('hm'), ...store.list('lb')]) {
    if (!r.facility || find.byFacility(r.facility)) continue
    const s = (seen[r.facility] ||= { count: 0, votes: {} })
    s.count++
    const acc = store.accounts.get(r.account)
    const name = acc?.o && find.byName(acc.o)
    if (name) s.votes[name] = (s.votes[name] || 0) + 1
  }
  return Object.entries(seen).map(([facility, s]) => {
    const [top, second] = Object.entries(s.votes).sort((a, b) => b[1] - a[1])
    return { facility, count: s.count, office: top && top[1] > (second?.[1] || 0) ? top[0] : '' }
  }).sort((a, b) => b.count - a.count)
}
