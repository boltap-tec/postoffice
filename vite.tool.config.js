import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// The screens of the offline SPM Tool, packed into the Windows installer by desktop/.
const { version } = JSON.parse(readFileSync(new URL('./desktop/package.json', import.meta.url)))
export default defineConfig({
  plugins: [react()],
  define: { __TOOL_VERSION__: JSON.stringify(version) },
  build: { outDir: 'desktop/app', emptyOutDir: true, chunkSizeWarningLimit: 700, rollupOptions: { input: 'tool.html' } },
})
