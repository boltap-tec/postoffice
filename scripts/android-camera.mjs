// Adds the camera permission to the generated Android project, for scanning article barcodes.
// Run after "npx cap add android". Safe to run again.
import { readFileSync, writeFileSync } from 'node:fs'

const file = 'android/app/src/main/AndroidManifest.xml'
const xml = readFileSync(file, 'utf8')
if (xml.includes('android.permission.CAMERA')) console.log('Camera permission already present')
else {
  const out = xml.replace('</manifest>', `    <uses-permission android:name="android.permission.CAMERA" />
    <uses-feature android:name="android.hardware.camera" android:required="false" />
</manifest>`)
  if (out === xml) throw new Error(`${file} has no </manifest>`)
  writeFileSync(file, out)
  console.log('Camera permission added')
}
