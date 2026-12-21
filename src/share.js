// Sends image files to WhatsApp and other apps. The Android app cannot use the browser's share, so it uses the phone's own.
import { Capacitor } from '@capacitor/core'

export const inApp = () => Capacitor.isNativePlatform()
const appCanShare = () => Capacitor.isPluginAvailable('Share') && Capacitor.isPluginAvailable('Filesystem')

export const canShareFiles = (files) => (inApp() ? appCanShare() : !!navigator.canShare?.({ files }))

const base64 = (file) => new Promise((res, rej) => {
  const r = new FileReader()
  r.onload = () => res(r.result.split(',')[1])
  r.onerror = () => rej(r.error)
  r.readAsDataURL(file)
})

// Returns false when the user closed the share screen.
export async function shareFiles(files, title) {
  try {
    if (inApp()) {
      const [{ Share }, { Filesystem, Directory }] = await Promise.all([import('@capacitor/share'), import('@capacitor/filesystem')])
      const uris = []
      for (const f of files) uris.push((await Filesystem.writeFile({ path: f.name, data: await base64(f), directory: Directory.Cache })).uri)
      await Share.share({ files: uris, dialogTitle: title })
    } else await navigator.share({ files })
    return true
  } catch (e) {
    if (e?.name === 'AbortError' || /cancel/i.test(e?.message || '')) return false
    throw e
  }
}
