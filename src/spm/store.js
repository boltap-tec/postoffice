// The SPM records of one office, used by the website and by the offline tool.
//   website: every change goes to the server at once; nothing is kept in the browser.
//   tool:    `disk` is given; a change is saved on the computer and sent at the next sync.
const PART = 500 // accounts in one 'balpart' record (see supabase/spm.sql)
const idOf = (r) => `${r.kind}|${r.key}`

export const isOffline = (e) => !navigator.onLine || /fetch|network|load failed|timed? ?out/i.test(e?.message || '')

export class SpmStore {
  constructor({ api, officeId, disk = null }) {
    Object.assign(this, { api, officeId, disk })
    this.rows = new Map()
    this.cursor = 0
    this.lastSync = null
    this.syncing = null
    this.version = 0
    this.listeners = new Set()
  }
  subscribe = (fn) => { this.listeners.add(fn); return () => this.listeners.delete(fn) }
  snapshot = () => this.version
  changed() { this.version++; this.cache = {}; this.listeners.forEach((f) => f()) }

  // Tool: open what is on this computer.
  async open() {
    const { rows, meta } = await this.disk.load()
    this.rows = new Map(rows.map((r) => [idOf(r), r]))
    this.cursor = meta.cursor || 0
    this.lastSync = meta.lastSync || null
    this.changed()
  }

  get pending() { let n = 0; for (const r of this.rows.values()) if (r.dirty && r.kind !== 'balpart') n++; return n }

  // list: [{ kind, key, data, deleted }]
  async put(list) {
    const at = Date.now()
    const rows = list.map((r) => {
      const old = this.rows.get(idOf(r))
      // Always later than the version it replaces, even if this computer's clock is slow.
      return { kind: r.kind, key: r.key, data: r.deleted ? null : r.data, deleted: !!r.deleted, changed_at: new Date(Math.max(at, old ? Date.parse(old.changed_at) + 1 : 0)).toISOString(), dirty: true }
    })
    if (this.disk) { await this.apply(rows) } else { await this.push(rows) }
  }

  async apply(rows, meta) {
    const next = new Map(this.rows)
    for (const r of rows) next.set(idOf(r), r)
    // Accounts of an older Last Balance file are no longer needed.
    const drop = []
    if (rows.some((r) => r.kind === 'balfile')) {
      for (const [id, r] of next) {
        if (r.kind !== 'balpart') continue
        const [scheme, batch] = r.key.split('#')
        const f = next.get(`balfile|${scheme}`)
        if (f && (f.deleted || f.data.batch !== batch) && r.changed_at <= f.changed_at) { next.delete(id); drop.push(id) }
      }
    }
    // Deleted and already on the server: nothing left to remember.
    for (const r of rows) if (r.deleted && !r.dirty) { next.delete(idOf(r)); drop.push(idOf(r)) }
    if (this.disk) await this.disk.save(rows.filter((r) => next.has(idOf(r))), drop, meta)
    this.rows = next
    this.changed()
  }

  async push(rows) {
    let part = [], size = 0
    const send = async () => {
      if (!part.length) return
      const sent = part; part = []; size = 0
      const { lost } = await this.api.push(this.officeId, sent.map(({ kind, key, data, deleted, changed_at }) => ({ kind, key, data, deleted, changed_at })), new Date().toISOString())
      const theirs = new Map(lost.map((r) => [idOf(r), { ...r, dirty: false }]))
      // A row changed again while it was being sent stays waiting.
      const done = sent.filter((r) => { const now = this.rows.get(idOf(r)); return !this.disk || (now && now.changed_at === r.changed_at) })
      await this.apply(done.map((r) => theirs.get(idOf(r)) || { ...r, dirty: false }))
    }
    // Accounts first, then the file record that points to them.
    const order = { balpart: 0, balfile: 1 }
    for (const r of [...rows].sort((a, b) => (order[a.kind] ?? 2) - (order[b.kind] ?? 2))) {
      const n = r.kind === 'balpart' ? JSON.stringify(r.data).length : 300
      if (part.length && (size + n > 700000 || part.length >= 500)) await send()
      part.push(r); size += n
    }
    await send()
  }

  // Send what is waiting, then fetch what others changed.
  sync() {
    this.syncing ||= this.doSync().finally(() => { this.syncing = null; this.changed() })
    this.changed()
    return this.syncing
  }
  async doSync() {
    await this.push([...this.rows.values()].filter((r) => r.dirty))
    for (let more = true; more;) {
      const res = await this.api.pull(this.officeId, this.cursor)
      const mine = res.rows.filter((r) => !this.rows.get(idOf(r))?.dirty).map((r) => ({ ...r, dirty: false }))
      await this.apply(mine, { cursor: res.last })
      this.cursor = res.last
      more = res.more
    }
    const at = this.api.synced ? await this.api.synced(this.officeId) : new Date().toISOString()
    if (this.disk) await this.disk.save([], [], { lastSync: at })
    this.lastSync = at
  }

  // ---------- Reading ----------
  memo(name, make) { return ((this.cache ||= {})[name] ??= make()) }
  list(kind) {
    return this.memo(kind, () => [...this.rows.values()].filter((r) => r.kind === kind && !r.deleted).map((r) => ({ ...r.data, key: r.key, waiting: r.dirty })))
  }
  // Last Balance accounts of every scheme: Map account -> { a, n, c, d, b, l, o, scheme }
  get accounts() {
    return this.memo('accounts', () => {
      const out = new Map()
      const files = Object.fromEntries(this.list('balfile').map((f) => [f.key, f]))
      for (const r of this.rows.values()) {
        if (r.kind !== 'balpart' || r.deleted) continue
        const [scheme, batch] = r.key.split('#')
        if (files[scheme]?.batch === batch) for (const x of r.data) out.set(x.a, { ...x, scheme })
      }
      return out
    })
  }

  // ---------- Writing ----------
  // Adds records that are not there yet; returns how many were new.
  async addNew(kind, records) {
    const fresh = records.filter((r) => { const o = this.rows.get(`${kind}|${r.key}`); return !o || o.deleted })
    if (fresh.length) await this.put(fresh.map((r) => ({ kind, key: r.key, data: r.data })))
    return fresh.length
  }
  async saveBalance(scheme, fileName, records) {
    const batch = crypto.randomUUID()
    const list = []
    for (let i = 0; i < records.length; i += PART) list.push({ kind: 'balpart', key: `${scheme}#${batch}#${i / PART}`, data: records.slice(i, i + PART).map((r) => r.data) })
    list.push({ kind: 'balfile', key: scheme, data: { batch, rows: records.length, file: fileName, imported: new Date().toISOString() } })
    await this.put(list)
  }
  remove(kind, key) { return this.put([{ kind, key, deleted: true }]) }
}

export function serverApi(supabase, device) {
  const rpc = async (fn, args) => {
    const { data, error } = await supabase.rpc(fn, args)
    if (error) throw new Error(/function|schema cache/i.test(error.message) && /find|exist/i.test(error.message) ? 'The SPM module is not set up yet: run supabase/spm.sql once in Supabase' : error.message)
    return data
  }
  return {
    push: (p_office, p_rows, p_now) => rpc('spm_push', { p_office, p_rows, p_now }),
    pull: (p_office, p_after) => rpc('spm_pull', { p_office, p_after }),
    ...(device && { synced: (p_office) => rpc('spm_synced', { p_office, p_device: device.id, p_version: device.version }) }),
  }
}
