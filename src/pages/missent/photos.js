// Photos of missent articles, kept in the private Storage bucket "missent" as <date>/<division>/<article id>.jpg
import { supabase } from '../../supabase'

const bucket = () => supabase.storage.from('missent')
const must = ({ data, error }) => { if (error) throw error; return data }

// A phone photo is 3 to 8 MB. 1280 px JPEG keeps the address readable at about 0.1 to 0.3 MB.
export async function shrinkPhoto(file) {
  const image = await createImageBitmap(file)
  const k = Math.min(1, 1280 / Math.max(image.width, image.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(image.width * k); canvas.height = Math.round(image.height * k)
  const g = canvas.getContext('2d')
  g.fillStyle = '#fff'; g.fillRect(0, 0, canvas.width, canvas.height)
  g.imageSmoothingQuality = 'high'
  g.drawImage(image, 0, 0, canvas.width, canvas.height)
  image.close()
  const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.7))
  if (!blob) throw new Error('The photo could not be read')
  return blob
}

export async function savePhoto(id, blob, pin) {
  const path = must(await supabase.rpc('missent_photo_start', { p_id: id, p_pin: pin || null }))
  const { error } = await bucket().upload(path, blob, { contentType: 'image/jpeg' })
  // Marks the article even when the upload answer was lost on a weak network but the file did arrive.
  const there = must(await supabase.rpc('missent_photo_done', { p_id: id }))
  if (!there) throw error || new Error('The photo was not saved')
}

export async function removePhoto(id, pin) {
  const path = must(await supabase.rpc('missent_photo_start', { p_id: id, p_pin: pin || null }))
  must(await bucket().remove([path]))
  if (must(await supabase.rpc('missent_photo_done', { p_id: id }))) throw new Error('The photo could not be removed. Try again.')
}

export const loadPhoto = async (a) => must(await bucket().download(`${a.entry_date}/${a.division_id}/${a.id}.jpg`))

// Everything directly inside a folder of the bucket (listed in pages).
async function listAll(folder) {
  const out = []
  for (;;) {
    const page = must(await bucket().list(folder, { limit: 1000, offset: out.length, sortBy: { column: 'name', order: 'asc' } }))
    out.push(...page)
    if (page.length < 1000) return out
  }
}

// All photo files from one date to another. division '' = every division. Also finds photos whose article was deleted.
export async function findPhotos(from, to, division) {
  const files = []
  for (const day of await listAll('')) {
    if (day.name < from || day.name > to) continue
    const folders = division ? [division] : (await listAll(day.name)).map((d) => d.name)
    for (const f of folders) files.push(...(await listAll(`${day.name}/${f}`)).map((x) => ({ path: `${day.name}/${f}/${x.name}`, size: Number(x.metadata?.size) || 0 })))
  }
  return files
}

export async function clearPhotos(files, from, to, division, onProgress) {
  let done = 0
  try {
    for (let i = 0; i < files.length; i += 100) {
      done += must(await bucket().remove(files.slice(i, i + 100).map((f) => f.path))).length
      onProgress(done)
    }
  } finally {
    // Also after a failure half way: articles must not show a photo that is gone.
    must(await supabase.rpc('missent_photos_cleared', { p_from: from, p_to: to, p_division: division || null }))
  }
  return done
}
