import { spawn } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, renameSync, statSync } from 'node:fs'
import { join, normalize, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { app, BrowserWindow, dialog, ipcMain, net, protocol, safeStorage, session, shell } from 'electron'
import { isLocal, PROVIDERS, type ProviderId } from '../../shared/providers'
import { defaults, merge } from '../../shared/settings'
import { CATEGORIES, type Api, type Category, type Channel, type MainEvent, type Settings, type UiCommand } from '../../shared/types'
import { Agents, AGENTS, which } from '../agents/agents'
import { Assistant } from '../ai/assistant'
import { listModels, pullModel, type Brain } from '../ai/providers'
import { Store } from '../memory/store'
import { catalog } from '../tools/catalog'
import { Toolbox } from '../tools/toolbox'
import { Speech } from '../voice/speech'
import { WindowsController } from '../windows/controller'

const DEV_URL = app.isPackaged ? undefined : process.env.ELECTRON_RENDERER_URL
const ORIGIN = DEV_URL ? new URL(DEV_URL).origin : 'app://jarvis'
const resources = app.isPackaged ? process.resourcesPath : join(app.getAppPath(), 'resources')
if (process.env.JARVIS_DATA) app.setPath('userData', process.env.JARVIS_DATA)

// A real origin: workers, wasm and getUserMedia do not work from file://.
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }])
if (!app.requestSingleInstanceLock()) app.exit()

let win: BrowserWindow | undefined
const emit = (e: MainEvent) => {
  if (win && !win.isDestroyed()) win.webContents.send('event', e)
}

const logFile = join(app.getPath('userData'), 'logs', 'jarvis.log')
mkdirSync(join(logFile, '..'), { recursive: true })
function log(message: string): void {
  try {
    if (existsSync(logFile) && statSync(logFile).size > 1_000_000) renameSync(logFile, `${logFile}.1`)
    appendFileSync(logFile, `${new Date().toISOString()} ${message}\n`)
  } catch { /* a full disk must not take the app down */ }
}
process.on('uncaughtException', (e) => log(`Excepción: ${e.stack}`))
process.on('unhandledRejection', (e) => log(`Promesa rechazada: ${(e as Error)?.stack ?? e}`))

const store = new Store(join(app.getPath('userData'), 'jarvis.db'))

function loadSettings(): Settings {
  try {
    return merge(defaults, JSON.parse(store.get('settings') ?? '{}'))
  } catch {
    log('Los ajustes guardados estaban dañados; se usan los de fábrica.')
    return defaults
  }
}
let settings = loadSettings()
function save(next: Settings): Settings {
  settings = next
  store.set('settings', JSON.stringify(settings))
  emit({ type: 'settings', settings })
  return settings
}

const baseUrl = (id: ProviderId) => (settings.ai.baseUrl[id] || PROVIDERS[id].baseUrl).replace(/\/+$/, '')
function secret(id: ProviderId): string | undefined {
  const saved = store.get(`secret:${id}`)
  if (!saved) return undefined
  try {
    const { host, data } = JSON.parse(saved) as { host: string; data: string }
    // A key only ever goes to the server it was entered for.
    return host === new URL(baseUrl(id)).host ? safeStorage.decryptString(Buffer.from(data, 'base64')) : undefined
  } catch {
    return undefined
  }
}
function brain(): Brain {
  const id = settings.ai.provider
  const p = PROVIDERS[id]
  const url = baseUrl(id)
  return { kind: p.kind, baseUrl: url, model: settings.ai.model[id] || p.model || '', key: secret(id), local: isLocal(url) }
}

/** Requests answered by the interface: camera, panels and confirmations. */
const waiting = new Map<number, { resolve: (v: string) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }>()
let nextId = 0
function ui(name: UiCommand, arg = ''): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!win || win.isDestroyed()) return reject(new Error('La interfaz no está abierta.'))
    const id = ++nextId
    const timer = setTimeout(() => {
      waiting.delete(id)
      reject(new Error('La interfaz no ha respondido a tiempo.'))
    }, 60_000)
    waiting.set(id, { resolve, reject, timer })
    emit({ type: 'command', id, name, arg })
  })
}
const confirm = (question: string) => ui('confirm', question).then((v) => v === 'yes', () => false)

const agents = new Agents(() => settings.agents)
const speech = new Speech(join(resources, 'speech'), () => settings.voice, log)
const windows = new WindowsController({
  openPath: shell.openPath,
  openExternal: (url) => shell.openExternal(url),
  trashItem: shell.trashItem,
  folder: (name) => app.getPath(name),
  gpu: async () => {
    const { gpuDevice = [] } = (await app.getGPUInfo('complete')) as { gpuDevice?: { active: boolean; deviceString?: string; vendorString?: string; vendorId: number }[] }
    const names = gpuDevice.map((g) => g.deviceString || g.vendorString || ({ 0x10de: 'NVIDIA', 0x1002: 'AMD', 0x8086: 'Intel' })[g.vendorId]).filter(Boolean)
    return [...new Set(names)].join(', ') || 'no identificada'
  },
  scripts: resources,
}, () => settings.customApps)
const memoryChanged = () => emit({ type: 'memory' })
const tools = new Toolbox(catalog({ store, windows, agents, settings: () => settings, patch: (p) => save(merge(settings, p)), ui, memoryChanged }))
const assistant = new Assistant({ store, tools, settings: () => settings, brain, emit, confirm, log })

const text = (v: unknown, max: number): string => {
  if (typeof v !== 'string' || v.length > max) throw new Error('Dato no válido')
  return v
}
const int = (v: unknown): number => {
  if (!Number.isSafeInteger(v)) throw new Error('Dato no válido')
  return v as number
}
const key = <T extends object>(v: unknown, of: T): keyof T => {
  if (typeof v !== 'string' || !Object.hasOwn(of, v)) throw new Error('Dato no válido')
  return v as keyof T
}

const handlers: { [K in Channel]: (...args: Parameters<Api[K]>) => ReturnType<Api[K]> | Promise<ReturnType<Api[K]>> } = {
  'settings:get': () => settings,
  'settings:patch': (patch) => {
    const next = merge(settings, patch)
    // Programs and the agents' folder can only be added from the system dialogs below; here, only removed.
    next.customApps = settings.customApps.filter((a) => next.customApps.some((b) => b?.name === a.name))
    if (next.agents.workspace) next.agents.workspace = settings.agents.workspace
    return save(next)
  },
  'settings:reset': () => save({ ...defaults, customApps: settings.customApps }),
  'assistant:send': (t) => assistant.handle(text(t, 8000)),
  'assistant:cancel': () => {
    assistant.cancel()
    agents.cancel()
  },
  'assistant:clear': () => assistant.clear(),
  'ai:status': async () => {
    const id = settings.ai.provider
    const b = brain()
    const base = {
      provider: id, local: b.local, model: b.model, hasKey: !!b.key,
      ...(id === 'ollama' ? { installed: !!which('ollama') || existsSync(join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Ollama', 'ollama.exe')) } : {}),
    }
    try {
      const models = await listModels(b)
      const modelReady = !!b.model && (models.includes(b.model) || models.includes(`${b.model}:latest`))
      const detail = modelReady ? 'Listo' : !b.model ? 'Elige un modelo.' : id === 'ollama' ? `El modelo ${b.model} no está descargado. Pulsa «Descargar».` : `El proveedor no ofrece ${b.model}.`
      return { ...base, online: true, detail, models, modelReady }
    } catch (e) {
      const detail = id === 'ollama' && base.installed ? 'Ollama está instalado pero parado. Pulsa «Iniciar».' : id === 'ollama' ? 'Ollama no está instalado. Descárgalo de ollama.com.' : (e as Error).message
      return { ...base, online: false, detail, models: [], modelReady: false }
    }
  },
  'ai:pull': (model) => {
    if (!/^[\w.\-/]+(:[\w.-]+)?$/.test(text(model, 200))) throw new Error('El nombre del modelo no es válido.')
    let last = 0
    pullModel(baseUrl('ollama'), model, (status, percent) => {
      if (Date.now() - last < 250) return
      last = Date.now()
      emit({ type: 'pull', model, status, percent, done: false })
    }).then(
      () => emit({ type: 'pull', model, status: 'Descarga completa', percent: 100, done: true }),
      (e: Error) => emit({ type: 'pull', model, status: '', percent: 0, done: true, error: e.message }),
    )
  },
  'ai:start': () => {
    const bin = which('ollama') ?? join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Ollama', 'ollama.exe')
    if (!existsSync(bin)) throw new Error('Ollama no está instalado.')
    spawn(bin, ['serve'], { detached: true, stdio: 'ignore', windowsHide: true }).on('error', (e) => log(`Ollama: ${e.message}`)).unref()
  },
  'ai:secret': (provider, value) => {
    const id = key(provider, PROVIDERS)
    if (!text(value, 1000).trim()) return store.set(`secret:${id}`, null)
    if (!safeStorage.isEncryptionAvailable()) throw new Error('Este sistema no permite cifrar la clave, así que no la guardo.')
    store.set(`secret:${id}`, JSON.stringify({ host: new URL(baseUrl(id)).host, data: safeStorage.encryptString(value.trim()).toString('base64') }))
  },
  'speech:status': () => speech.status(),
  'speech:transcribe': (wav) => {
    if (!(wav instanceof ArrayBuffer) || wav.byteLength > 4_000_000) throw new Error('Audio no válido')
    return speech.transcribe(wav)
  },
  'speech:synthesize': (t) => speech.synthesize(text(t, 2000)),
  'memory:list': (query) => (text(query, 200).trim() ? store.search(query) : store.list()),
  'memory:save': (category, t) => {
    store.save(key(category, CATEGORIES) as Category, text(t, 1000))
    memoryChanged()
  },
  'memory:update': (id, t, done) => {
    store.update(int(id), text(t, 1000), done === true)
    memoryChanged()
  },
  'memory:remove': (id) => {
    store.remove(int(id))
    memoryChanged()
  },
  'memory:clear': () => {
    store.clearMemories()
    memoryChanged()
  },
  'actions:list': () => store.actions(),
  'actions:clear': () => store.clearActions(),
  'system:info': () => windows.info(),
  'tools:list': () => tools.list(),
  'agents:list': () => agents.list(),
  'agents:run': async (id, task) => {
    const agent = key(id, AGENTS)
    try {
      const out = await agents.run(agent, text(task, 8000))
      store.logAction('delegate_to_agent', { agent, task }, true, out)
      return out
    } catch (e) {
      store.logAction('delegate_to_agent', { agent, task }, false, (e as Error).message)
      throw e
    }
  },
  'agents:info': (id, what) => agents.info(key(id, AGENTS), text(what, 40)),
  'agents:cancel': () => agents.cancel(),
  'agents:workspace': async () => {
    const r = await dialog.showOpenDialog(win!, { title: 'Carpeta de trabajo de los agentes', properties: ['openDirectory', 'createDirectory'] })
    return r.canceled ? settings : save({ ...settings, agents: { ...settings.agents, workspace: r.filePaths[0] } })
  },
  'apps:add': async (name) => {
    const label = text(name, 60).trim()
    if (!label) throw new Error('Escribe primero el nombre con el que la llamarás.')
    const r = await dialog.showOpenDialog(win!, { title: `Programa para «${label}»`, properties: ['openFile'], filters: process.platform === 'win32' ? [{ name: 'Programas', extensions: ['exe', 'lnk'] }] : [] })
    if (r.canceled) return settings
    return save({ ...settings, customApps: [...settings.customApps.filter((a) => a.name !== label), { name: label, path: r.filePaths[0] }] })
  },
  'ui:result': (id, ok, value) => {
    const w = waiting.get(int(id))
    if (!w) return
    waiting.delete(id)
    clearTimeout(w.timer)
    if (ok) w.resolve(text(value, 4000))
    else w.reject(new Error(text(value, 4000)))
  },
  'log:error': (message) => log(`Interfaz: ${text(message, 4000)}`),
}

for (const [channel, handler] of Object.entries(handlers)) {
  ipcMain.handle(channel, (event, ...args) => {
    const frame = event.senderFrame
    if (!frame || frame.parent || new URL(frame.url).origin !== ORIGIN && !frame.url.startsWith(`${ORIGIN}/`)) throw new Error('Origen no permitido')
    return (handler as (...a: unknown[]) => unknown)(...args)
  })
}

const CSP = [
  "default-src 'none'", "script-src 'self' 'wasm-unsafe-eval'", "worker-src 'self'", "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:", "media-src 'self' blob:", "connect-src 'self'", "font-src 'self'", "base-uri 'none'", "form-action 'none'",
].join('; ')

function serve(): void {
  const root = join(import.meta.dirname, '../renderer')
  protocol.handle('app', async (request) => {
    const path = normalize(join(root, decodeURIComponent(new URL(request.url).pathname)))
    if (!path.startsWith(root + sep)) return new Response(null, { status: 403 })
    const res = await net.fetch(pathToFileURL(path).href).catch(() => null)
    if (!res) return new Response(null, { status: 404 })
    const headers = new Headers(res.headers)
    headers.set('content-security-policy', CSP)
    if (path.endsWith('.wasm')) headers.set('content-type', 'application/wasm')
    return new Response(res.body, { status: res.status, headers })
  })
}

function createWindow(): void {
  win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 960, minHeight: 640, show: false, backgroundColor: '#02060d', autoHideMenuBar: true,
    title: 'J.A.R.V.I.S.',
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
      // Voice and gestures must keep working behind other windows.
      backgroundThrottling: false,
      autoplayPolicy: 'no-user-gesture-required',
    },
  })
  win.once('ready-to-show', () => win!.show())
  win.on('closed', () => (win = undefined))
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  win.webContents.on('render-process-gone', (_, d) => {
    log(`La interfaz se ha cerrado: ${d.reason}`)
    if (d.reason !== 'clean-exit' && win && !win.isDestroyed()) win.reload()
  })
  void win.loadURL(DEV_URL ?? 'app://jarvis/index.html')
}

app.on('second-instance', () => {
  if (win?.isMinimized()) win.restore()
  win?.focus()
})
app.on('window-all-closed', () => app.quit())
app.on('will-quit', () => {
  assistant.cancel()
  agents.cancel()
  speech.stop()
  store.close()
})

void app.whenReady().then(() => {
  app.setAppUserModelId('com.choicezero.jarvis')
  serve()
  // Camera and microphone, for this interface only. Everything else is refused.
  const ours = (url: string) => url === ORIGIN || url.startsWith(`${ORIGIN}/`)
  session.defaultSession.setPermissionRequestHandler((wc, permission, allow, details) => allow(permission === 'media' && wc === win?.webContents && ours(details.requestingUrl)))
  session.defaultSession.setPermissionCheckHandler((_, permission, origin) => permission === 'media' && ours(origin))
  createWindow()
})
