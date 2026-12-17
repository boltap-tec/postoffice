// Only does something inside the Android APK (Capacitor). Harmless in a browser.
import { Capacitor } from '@capacitor/core'

export async function setupNative() {
  if (!Capacitor.isNativePlatform()) return
  try {
    const { App } = await import('@capacitor/app')
    App.addListener('backButton', ({ canGoBack }) => {
      if (canGoBack) window.history.back()
      else App.exitApp()
    })
    // When the app comes back to the foreground after a long time, reload so
    // the user always sees the latest deployed version.
    let hiddenAt = 0
    App.addListener('appStateChange', ({ isActive }) => {
      if (!isActive) hiddenAt = Date.now()
      else if (hiddenAt && Date.now() - hiddenAt > 30 * 60 * 1000) window.location.reload()
    })
  } catch {
    /* plugin not available */
  }
}
