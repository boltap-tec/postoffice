// Reads the barcode on an article label. Loaded only when Scan is opened.
// The reader is part of our own site, so it works the same on Android, iPhone and in the APK.
import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader'
import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url'

prepareZXingModule({ overrides: { locateFile: (path, prefix) => (path.endsWith('.wasm') ? wasmUrl : prefix + path) } })

const canvas = document.createElement('canvas')
const ctx = canvas.getContext('2d', { willReadFrequently: true })

// Real labels are often a little blurred or shaded. One size and one contrast method misses many of
// them, so each camera frame takes the next of these tries, and a photo goes through all of them.
const TRIES = [[1280], [640], [1280, 'FixedThreshold'], [900], [640, 'FixedThreshold']]
const PHOTO_TRIES = [...TRIES, [2000], [2000, 'FixedThreshold'], [3200]]

// source: a playing <video> or an ImageBitmap. Returns the texts of the barcodes seen.
async function read(source, [max, binarizer = 'LocalAverage']) {
  const w = source.videoWidth || source.width, h = source.videoHeight || source.height
  if (!w || !h) return []
  const k = Math.min(1, max / Math.max(w, h))
  canvas.width = Math.round(w * k); canvas.height = Math.round(h * k)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height)
  const found = await readBarcodes(ctx.getImageData(0, 0, canvas.width, canvas.height), { formats: ['Code39', 'Code128'], tryHarder: true, binarizer, maxNumberOfSymbols: 10 })
  return found.filter((b) => b.isValid).map((b) => b.text.toUpperCase().replace(/[^A-Z0-9]/g, ''))
}

export const readFrame = (video, n) => read(video, TRIES[n % TRIES.length])

// isGood(text) ends the search early; otherwise whatever was read is returned.
export async function readPhoto(file, isGood) {
  const image = await createImageBitmap(file)
  const seen = new Set()
  try {
    for (const t of PHOTO_TRIES) {
      for (const text of await read(image, t)) seen.add(text)
      const good = [...seen].filter(isGood)
      if (good.length) return good
    }
    return [...seen]
  } finally { image.close() }
}
