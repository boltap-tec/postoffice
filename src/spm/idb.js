// Keeps the tool's data on the office computer (IndexedDB). A change and its place in
// the sync are saved together, so a power cut cannot leave half of it.
export function openIdb(name = 'spm') {
  const db = new Promise((res, rej) => {
    const r = indexedDB.open(name, 1)
    r.onupgradeneeded = () => { r.result.createObjectStore('rows'); r.result.createObjectStore('meta') }
    r.onsuccess = () => res(r.result)
    r.onerror = () => rej(r.error)
  })
  const run = async (mode, fn) => {
    const tx = (await db).transaction(['rows', 'meta'], mode, { durability: 'strict' })
    const out = fn(tx.objectStore('rows'), tx.objectStore('meta'))
    return new Promise((res, rej) => {
      tx.oncomplete = () => res(typeof out === 'function' ? out() : undefined)
      tx.onerror = tx.onabort = () => rej(tx.error || new Error('Could not save on this computer'))
    })
  }
  return {
    load: () => run('readonly', (rows, meta) => { const a = rows.getAll(), k = meta.getAllKeys(), v = meta.getAll(); return () => ({ rows: a.result, meta: Object.fromEntries(k.result.map((x, i) => [x, v.result[i]])) }) }),
    save: (put = [], del = [], meta = {}) => run('readwrite', (rows, m) => {
      for (const r of put) rows.put(r, `${r.kind}|${r.key}`)
      for (const id of del) rows.delete(id)
      for (const [k, v] of Object.entries(meta)) m.put(v, k)
    }),
    clear: () => run('readwrite', (rows, m) => { rows.clear(); m.clear() }),
  }
}
