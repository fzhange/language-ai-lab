const { app, BrowserWindow, Menu, Tray, globalShortcut, ipcMain, clipboard, dialog, nativeImage, systemPreferences, shell } = require('electron')
const path = require('node:path')
const fs = require('node:fs/promises')
const { pathToFileURL } = require('node:url')
const { DEFAULT_URL, validateUrl, checkConnection } = require('./service.cjs')
const { explain } = require('./mentor.cjs')
const { captureSelection, createSelectionShortcut, hasSelectionPermission } = require('./selection.cjs')
const { createSpeechController } = require('./speech.cjs')

if (!app.isPackaged) require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true })
if (!app.isPackaged && process.env.TRANSLATE_USER_DATA_DIR) {
  app.setPath('userData', process.env.TRANSLATE_USER_DATA_DIR)
}
const devUrl = !app.isPackaged ? process.env.ELECTRON_RENDERER_URL : undefined
const rendererFile = path.join(__dirname, '..', 'dist', 'index.html')
const rendererUrl = devUrl || pathToFileURL(rendererFile).href
const shortcut = process.platform === 'darwin' ? 'Command+B' : 'Control+B'
let window
let quitting = false
let controller
let settings
let shortcutRegistered = false
let rendererReady = false
let pendingWake
let translationSettled
let tray
let thinking = false
let trayAnimation
let lastTranslation = ''
let rasterWindow
let trayFrames = { idle: [], thinking: [] }
const speech = createSpeechController({ onState: (payload) => {
  if (window && !window.isDestroyed()) window.webContents.send('speech:state', payload)
} })

function wake(payload = {}) {
  if (!window || window.isDestroyed()) return
  if (payload.text) speech.stop()
  if (window.isMinimized()) window.restore()
  window.show()
  app.focus({ steal: true })
  window.focus()
  if (rendererReady) window.webContents.send('window:wake', payload)
  else pendingWake = payload
}

async function loadTrayFrames() {
  try {
    const botkinDir = path.join(__dirname, '..', 'node_modules', 'botkin', 'dist')
    const [engine, resolve] = await Promise.all([
      import(pathToFileURL(path.join(botkinDir, 'bot.js')).href),
      import(pathToFileURL(path.join(botkinDir, 'resolve.js')).href),
    ])
    const config = resolve.bots.Pip
    rasterWindow = new BrowserWindow({
      show: false, width: 18, height: 18, frame: false, transparent: true,
      useContentSize: true, webPreferences: { offscreen: true },
    })
    rasterWindow.webContents.setBackgroundThrottling(false)
    await rasterWindow.loadURL('data:text/html;base64,' + Buffer.from(
      '<body style="margin:0;background:transparent"><div id="bot" style="width:18px;height:18px"></div></body>',
    ).toString('base64'))
    const capture = async (state) => {
      const frames = []
      for (let index = 0; index < 30; ++index) {
        const time = index * 6 / 30
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-120 -120 240 240" width="18" height="18">${engine.drawFlat(config, engine.poseAt(state, time))}</svg>`
        await rasterWindow.webContents.executeJavaScript(`document.getElementById('bot').innerHTML = ${JSON.stringify(svg)}`)
        await new Promise((resolve) => setTimeout(resolve, 20))
        frames.push(await rasterWindow.webContents.capturePage())
      }
      return frames
    }
    trayFrames = { idle: await capture('idle'), thinking: await capture('thinking') }
  } catch {
    const fallback = nativeImage.createFromPath(path.join(__dirname, '..', 'assets', 'icon.png'))
      .resize({ width: 18, height: 18 })
    trayFrames = { idle: Array(6).fill(fallback), thinking: Array(6).fill(fallback) }
  } finally {
    rasterWindow?.destroy()
    rasterWindow = undefined
  }
}

function setThinking(active) {
  thinking = active
  startTrayAnimation(trayFrames[active ? 'thinking' : 'idle'], 200)
}

function startTrayAnimation(frames, interval) {
  if (trayAnimation) { clearInterval(trayAnimation); trayAnimation = undefined }
  if (!tray || tray.isDestroyed()) return
  let frame = 0
  tray.setImage(frames[frame])
  tray.setToolTip(thinking ? 'Translate — thinking…' : 'Translate')
  trayAnimation = setInterval(() => {
    if (!tray || tray.isDestroyed()) return
    frame = (frame + 1) % frames.length
    tray.setImage(frames[frame])
  }, interval)
  updateTrayMenu()
}

function updateTrayMenu() {
  if (!tray || tray.isDestroyed()) return
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Show Translate', click: () => wake() },
    { label: 'Capture Selection', click: () => void selectionShortcut() },
    { label: 'Translate Clipboard', click: () => {
      const text = clipboard.readText()
      wake(text.trim() ? { text } : {})
    } },
    { label: 'Copy Last Translation', enabled: Boolean(lastTranslation), click: () => clipboard.writeText(lastTranslation) },
    { type: 'separator' },
    { label: 'Stop Thinking', enabled: thinking, click: () => void cancelTranslation() },
    { type: 'separator' },
    { role: 'quit' },
  ]))
}

function createTray() {
  if (!settings?.showInMenuBar || !trayFrames.idle.length) return
  if (tray && !tray.isDestroyed()) return
  tray = new Tray(trayFrames.idle[0])
  startTrayAnimation(trayFrames[thinking ? 'thinking' : 'idle'], 200)
  updateTrayMenu()
}

function destroyTray() {
  if (trayAnimation) { clearInterval(trayAnimation); trayAnimation = undefined }
  tray?.destroy()
  tray = undefined
}

async function cancelTranslation() {
  controller?.abort()
  await translationSettled
}

function trusted(event) {
  if (!window || event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame
      || event.senderFrame.url !== rendererUrl) throw new Error('Untrusted IPC sender.')
}

function handle(channel, fn) {
  ipcMain.handle(channel, async (event, ...args) => {
    trusted(event)
    return fn(...args)
  })
}

async function loadSettings() {
  let saved = {}
  try {
    saved = JSON.parse(await fs.readFile(path.join(app.getPath('userData'), 'settings.json'), 'utf8'))
  } catch { /* First launch or invalid settings uses the default endpoint. */ }
  const showInMenuBar = typeof saved.showInMenuBar === 'boolean' ? saved.showInMenuBar : true
  try { return { serviceUrl: validateUrl(saved.serviceUrl || process.env.LANGGRAPH_URL || DEFAULT_URL), showInMenuBar } }
  catch { return { serviceUrl: DEFAULT_URL, showInMenuBar } }
}

async function createWindow() {
  window = new BrowserWindow({
    width: 1060, height: 780, minWidth: 620, minHeight: 540,
    title: 'Translate', backgroundColor: '#fafafa', show: false,
    titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 18, y: 21 },
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      nodeIntegration: false, contextIsolation: true, sandbox: true,
    },
  })
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (event) => event.preventDefault())
  window.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  window.webContents.session.setPermissionCheckHandler(() => false)
  window.on('close', (event) => {
    speech.stop()
    if (!quitting) { event.preventDefault(); window.hide() }
  })
  window.webContents.on('did-start-loading', () => { rendererReady = false; speech.stop() })
  window.on('hide', () => speech.stop())
  window.once('ready-to-show', () => wake(pendingWake || {}))
  if (devUrl) await window.loadURL(devUrl)
  else await window.loadFile(rendererFile)
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => wake())
  app.on('activate', () => wake())
  app.on('before-quit', () => {
    quitting = true; controller?.abort(); speech.stop()
    destroyTray()
  })
  app.on('will-quit', () => globalShortcut.unregisterAll())
  app.whenReady().then(async () => {
    settings = await loadSettings()
    const selectionShortcut = createSelectionShortcut({
      capture: () => captureSelection({ app, systemPreferences }),
      wake,
      isFocused: () => window?.isFocused() ?? false,
    })
    shortcutRegistered = globalShortcut.register(shortcut, () => void selectionShortcut())
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      { label: 'Translate', submenu: [
        { role: 'about' }, { type: 'separator' },
        { label: 'Show Translate', click: () => wake() },
        { role: 'hide' }, { type: 'separator' }, { role: 'quit' },
      ] },
      { role: 'editMenu' },
      { label: 'Window', submenu: [{ role: 'minimize' }, { role: 'close' }] },
    ]))
    handle('window:ready', () => {
      rendererReady = true
      if (pendingWake) { window.webContents.send('window:wake', pendingWake); pendingWake = undefined }
    })
    handle('selection:permission', () => hasSelectionPermission({ app, systemPreferences }))
    handle('selection:request-permission', async () => {
      if (process.platform !== 'darwin') return false
      systemPreferences.isTrustedAccessibilityClient(true)
      await shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility')
      return hasSelectionPermission({ app, systemPreferences })
    })
    handle('settings:get', () => ({ ...settings, shortcutRegistered }))
    handle('settings:save', async (value) => {
      const next = {
        serviceUrl: validateUrl(value?.serviceUrl),
        showInMenuBar: typeof value?.showInMenuBar === 'boolean' ? value.showInMenuBar : settings.showInMenuBar,
      }
      if (next.serviceUrl !== settings.serviceUrl && controller) throw new Error('Finish or stop the current translation before changing the service.')
      await fs.writeFile(path.join(app.getPath('userData'), 'settings.json'), JSON.stringify(next), { mode: 0o600 })
      settings = next
      if (next.showInMenuBar) createTray()
      else destroyTray()
      return { ...settings, shortcutRegistered }
    })
    handle('translation:run', async (request, requestId) => {
      if (typeof requestId !== 'string' || !/^\d{1,16}$/.test(requestId)) throw new Error('Invalid request ID.')
      if (controller) throw new Error('A mentor explanation is already running.')
      const current = new AbortController()
      controller = current
      lastTranslation = ''
      setThinking(true)
      let settle
      translationSettled = new Promise((resolve) => { settle = resolve })
      const timeout = setTimeout(() => current.abort('timeout'), 180000)
      try {
        return await explain(settings.serviceUrl, request, {
          signal: current.signal, apiKey: process.env.LANGGRAPH_API_KEY,
          onText: (text) => {
            if (!current.signal.aborted && !window.isDestroyed()) window.webContents.send('mentor:text', { requestId, text })
          },
          onTranslation: (text, complete) => {
            if (!current.signal.aborted && !window.isDestroyed()) window.webContents.send('translation:text', { requestId, text, complete })
            if (complete && !current.signal.aborted) lastTranslation = text
          },
        })
      } catch (error) {
        if (current.signal.aborted) throw new Error(current.signal.reason === 'timeout'
          ? 'The mentor timed out. Check the agent service and try again.' : 'Explanation stopped.')
        if (error.status === 404 || (error.status === 400 && error.message?.includes('Invalid assistant'))) {
          throw new Error('Mentor graph not found. Restart generic-agent-service to load translation-mentor.')
        }
        if (error.status === 422) throw new Error('The service rejected the mentor input. Check the translation-mentor graph schema in the agent service.')
        if ([401, 403].includes(error.status)) throw new Error('Service access denied. Check gateway authentication.')
        if (error.status >= 500) throw new Error('The mentor service failed. Check the agent service logs.')
        if (error.name === 'ConnectionError') throw new Error('Cannot reach the agent service. Check its address and make sure it is running.')
        if (error instanceof TypeError) throw new Error('Cannot reach the agent service. Check its address and make sure it is running.')
        throw error
      } finally { clearTimeout(timeout); if (controller === current) controller = undefined; setThinking(false); settle() }
    })
    handle('translation:cancel', cancelTranslation)
    handle('speech:read', (text, requestId) => speech.speak(text, requestId))
    handle('speech:stop', () => speech.stop())
    handle('service:check', async () => {
      try { return await checkConnection(settings.serviceUrl, { apiKey: process.env.LANGGRAPH_API_KEY }) }
      catch { throw new Error('Cannot connect to the agent service. Check the address and make sure it is running.') }
    })
    handle('clipboard:read', () => clipboard.readText())
    handle('clipboard:write', (text) => {
      // A full conversation can exceed the 120,000-code-point model context limit
      // once its source, final reply and Markdown headings are included.
      if (typeof text !== 'string' || text.length > 1000000) throw new Error('Invalid clipboard text.')
      clipboard.writeText(text)
    })
    handle('window:hide', () => window.hide())
    await createWindow()
    await loadTrayFrames()
    createTray()
  }).catch((error) => {
    dialog.showErrorBox('Translate could not start', error.message)
    app.quit()
  })
}
