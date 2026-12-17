// Writes capacitor.config.json. The APK simply opens the live website (APP_URL),
// so every web deploy on Vercel is instantly what the APK shows - no APK update needed.
import { writeFileSync } from 'node:fs'

const appUrl = process.env.APP_URL
if (!appUrl || !/^https:\/\//.test(appUrl)) {
  console.error('Set APP_URL to your live https website, e.g. APP_URL=https://postoffice.vercel.app')
  process.exit(1)
}

const config = {
  appId: process.env.APP_ID || 'in.postoffice.portal',
  appName: process.env.APP_NAME || 'PO Portal',
  webDir: 'dist',
  server: {
    url: appUrl.replace(/\/$/, ''),
    cleartext: false,
    errorPath: 'offline.html',
  },
  android: { allowMixedContent: false },
}
writeFileSync('capacitor.config.json', JSON.stringify(config, null, 2))
console.log('capacitor.config.json ->', config.server.url)
