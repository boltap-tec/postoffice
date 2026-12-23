// Window of the SPM Tool. The screens are in app/ (built by `npm run tool:web`).
const { app, BrowserWindow, protocol, net, Menu } = require('electron')
const path = require('node:path')
const { pathToFileURL } = require('node:url')

const ROOT = path.join(__dirname, 'app')
// A fixed address of its own, so the saved data is always found again.
protocol.registerSchemesAsPrivileged([{ scheme: 'spm', privileges: { standard: true, secure: true, supportFetchAPI: true } }])

if (!app.requestSingleInstanceLock()) app.quit()
else {
  let win
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus() } })
  app.whenReady().then(() => {
    protocol.handle('spm', async (req) => {
      const file = path.normalize(path.join(ROOT, decodeURIComponent(new URL(req.url).pathname)))
      if (!file.startsWith(ROOT + path.sep)) return new Response('Not found', { status: 404 })
      const res = await net.fetch(pathToFileURL(file).toString())
      const headers = new Headers(res.headers)
      headers.set('Content-Security-Policy', "default-src 'self'; connect-src 'self' https://*.supabase.co; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; object-src 'none'; frame-src 'none'")
      return new Response(res.body, { status: res.status, headers })
    })
    Menu.setApplicationMenu(null)
    win = new BrowserWindow({
      width: 1280, height: 820, minWidth: 900, minHeight: 600, show: false, title: 'SPM Tool',
      webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false },
    })
    win.once('ready-to-show', () => { win.maximize(); win.show() })
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('spm://app/')) e.preventDefault() })
    win.webContents.session.setPermissionRequestHandler((_w, permission, done) => done(permission === 'persistent-storage'))
    win.loadURL('spm://app/tool.html')
  })
  app.on('window-all-closed', () => app.quit())
}
