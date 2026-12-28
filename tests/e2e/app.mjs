// Opens JARVIS for the end-to-end tests, in one of two ways:
//   JARVIS_EXE=path   the real application on Windows, through WebView2's debugging port.
//   otherwise         the same interface in the installed Chrome, with a stand-in for the native side.
// In both cases the core is the real one, running here instead of in its container.
import { spawn, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { basename, extname, join } from 'node:path'
import { chromium } from 'playwright-core'

export const root = join(import.meta.dirname, '../..')
export const shots = join(root, 'out/e2e')
export const exe = process.env.JARVIS_EXE
mkdirSync(shots, { recursive: true })
const profiles = []
export const profile = () => (profiles.push(mkdtempSync(join(tmpdir(), 'jarvis-e2e-'))), profiles.at(-1))
const children = new Set()
process.on('exit', () => {
  for (const c of children) c.kill()
  for (const p of profiles) try { rmSync(p, { recursive: true, force: true, maxRetries: 3 }) } catch { /* Windows may still hold a file */ }
})
const start = (...args) => {
  const child = spawn(...args)
  children.add(child)
  child.on('exit', () => children.delete(child))
  return child
}

const freePort = () => new Promise((ok) => {
  const s = createServer().listen(0, '127.0.0.1', () => {
    const { port } = s.address()
    s.close(() => ok(port))
  })
})

const token = randomBytes(32).toString('hex')
/** Stands in for GitHub. */
export const releases = { list: [{ tag_name: '2099.1.1', published_at: '2099-01-02T00:00:00Z', prerelease: false, body: '<b>Mejoras</b>' }, { tag_name: '2099.2.1-nightly.1', published_at: '2099-02-02T00:00:00Z', prerelease: true, body: '' }] }
const github = createServer((_, res) => (releases.list ? res.end(JSON.stringify(releases.list)) : res.writeHead(404).end())).listen(0, '127.0.0.1')
github.unref()
async function startCore(data, port) {
  if (!github.listening) await once(github, 'listening')
  const child = start(process.execPath, [join(root, 'infra/core.mjs')], { env: { ...process.env, JARVIS_TOKEN: token, DATA_DIR: data, SPEECH_DIR: join(root, 'resources/speech'), PORT: port, RELEASES_URL: `http://127.0.0.1:${github.address().port}` }, stdio: ['ignore', 'ignore', 'inherit'] })
  await until(() => fetch(`http://127.0.0.1:${port}/health`).then((r) => r.ok, () => false), 'el núcleo no arranca')
  return child
}

/** The answers of src-tauri, for the parts of the interface that need one. */
function nativeSide(port, server) {
  const config = { workspace: null, allowEdits: false, autostart: false, apps: [] }
  const secrets = {}
  const acts = []
  const links = []
  const exports = []
  /** Windows of programs, and where each was put. `opening` is the one that the next program shows. */
  const desktop = { opening: null, list: [{ id: '#1', title: 'Informe: Word', app: 'WINWORD' }], docks: [] }
  let phone = false
  const t3 = [{ id: 'mcp:a', title: 'Pruebas lentas', status: 'completed', waiting: true, at: '2026-12-01T10:00:00Z', link: 'https://app.t3.codes/threads/x/mcp:a' }]
  const said = [{ role: 'user', content: 'mira las pruebas' }, { role: 'assistant', content: '¿Las arreglo?' }]
  const programs = ['Firefox', 'GIMP', 'Spotify']
  const sync = () => fetch(`http://127.0.0.1:${port}/host`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ apps: config.apps, installed: programs, agents: ['claude', 't3'], phone, secrets }) }).then(() => null)
  const pixel = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='
  const act = ({ function: fn, args }) => {
    acts.push([fn, args])
    switch (fn) {
      case 'system_info': return JSON.stringify({ os: 'Windows 11', host: 'PRUEBA', cpu: 'CPU', cores: 8, cpuLoad: 12, memTotal: 16e9, memFree: 8e9, diskTotal: 5e11, diskFree: 2e11, gpu: 'GPU', uptime: 4000 })
      case 'window_list': return JSON.stringify(desktop.list)
      case 'window': if (args.action === 'close' && args.title !== '#1') desktop.list = desktop.list.filter((w) => w.id !== args.title); return 'Hecho.'
      case 'phone_look': return JSON.stringify({ elements: [{ label: 'Enviar', x: 1, y: 1 }], image: pixel })
      case 'apps_list': return JSON.stringify({ apps: programs, sources: ['flatpak', 'snap'] })
      case 'apps_manage':
        if (args.action === 'buscar') return 'org.videolan.VLC  VLC'
        if (args.action === 'instalar') programs.push('VLC')
        if (args.action === 'quitar') programs.pop()
        return `${args.source}: ${args.action} ${args.name}`
      case 'agent_extend': return args.action === 'listar' ? 'revisor@equipo 1.0' : `Instalado: ${args.name}`
      case 't3_list': return JSON.stringify(t3)
      case 't3_show': return JSON.stringify(said)
      case 't3_send': return said.push({ role: 'user', content: args.message }), 'Mensaje enviado a T3 Code.'
      case 't3_start': return t3.unshift({ ...t3[0], id: 'mcp:b', title: args.message, status: 'running', waiting: false }), 'Hilo empezado en T3 Code.'
      case 'pc_find': return JSON.stringify({ id: '#1', title: 'Informe: Word' })
      case 'pc_look': return JSON.stringify({ title: 'Informe: Word', elements: [{ label: 'Guardar', kind: 'botón', x: 1, y: 1 }] })
      case 'power': return args.action === 'cancelar' ? 'Cancelado. El ordenador sigue como estaba.' : 'Apagaré el ordenador en 15 segundos. Di «para» si cambias de idea.'
      case 'open_app': case 'open_program': return `He abierto ${args.name}.`
      default: return 'Hecho.'
    }
  }
  return {
    acts, links, exports, desktop, server, setPhone: (on) => (phone = on, sync()),
    invoke: async (cmd, a) => {
      if (cmd === 'act') return act(a)
      if (cmd === 'host_state') return { config, phone, secrets: Object.keys(secrets), agents: [{ id: 'claude', label: 'Claude Code', installed: true, extend: ['plugin listar', 'plugin buscar', 'plugin instalar'], ownPermissions: false, info: [], url: 'https://code.claude.com' }, { id: 't3', label: 'T3 Code', installed: true, extend: [], ownPermissions: true, info: [], url: 'https://t3.codes' }] }
      if (cmd === 'core_token') return token
      if (cmd === 'allow_edits') return void (config.allowEdits = a.on)
      if (cmd === 'autostart') return void (config.autostart = a.on)
      if (cmd === 'set_secret') a.value ? (secrets[a.provider] = { host: a.host, value: a.value }) : delete secrets[a.provider]
      if (cmd === 'set_secret' || cmd === 'sync_core' || cmd === 'find_programs') return sync()
      // Stopping kills the core of the tests, like the containers; `core` starts another one.
      if (cmd === 'stop_infra') return server.stopped = true, await server.stop(), null
      if (cmd === 'start_infra') {
        if (a.again) await new Promise((r) => setTimeout(r, 2000)) // a busy Docker: somebody may start it before this answers
        if (!server.stopped) return true
        if (a.again) return false
        await server.start()
        server.stopped = false
        return true
      }
      if (cmd === 'quit') return void (server.quit = true)
      if (cmd === 'cancel_agents' || cmd === 'power_failure') return null
      if (cmd === 'cancel_chat') return void acts.push(['cancel_chat'])
      if (cmd === 'save_export') return !!exports.push(a.text)
      if (cmd === 'clear_computer') return void (Object.keys(secrets).forEach((id) => delete secrets[id]), Object.assign(config, { allowEdits: false, autostart: false, apps: [] }))
      if (cmd === 'opened_window') {
        const w = desktop.opening
        if (w) desktop.list.push(w)
        desktop.opening = null
        return w
      }
      if (cmd === 'dock_window') return void desktop.docks.push([a.id, a.place])
      if (cmd === 'open_link') return void links.push(a.url)
      throw `no simulado: ${cmd}`
    },
  }
}

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm' }
/** The built interface with the application's own security policy. */
async function serveWeb(port) {
  const { csp } = JSON.parse(readFileSync(join(root, 'src-tauri/tauri.conf.json'), 'utf8')).app.security
  const server = createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname
    const file = join(root, 'out/web', path === '/' ? 'index.html' : path)
    if (path === '/favicon.ico') return res.writeHead(204).end() // only Chrome asks for it
    if (!existsSync(file)) return res.writeHead(404).end()
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'content-security-policy': csp.replace('48765', port) }).end(readFileSync(file))
  })
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
  server.unref()
  return `http://localhost:${server.address().port}`
}

async function inChrome(data, port, flags, server) {
  const native = nativeSide(port, server)
  const context = await chromium.launchPersistentContext(join(data, 'chrome'), {
    channel: 'chrome', headless: true, locale: 'es-ES', viewport: { width: 1440, height: 900 }, args: ['--mute-audio', '--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', ...flags],
  })
  const page = context.pages()[0]
  await page.exposeFunction('nativeSide', (cmd, args) => native.invoke(cmd, args).then((value) => ({ value }), (error) => ({ error })))
  await page.addInitScript((port) => {
    window.__TAURI_INTERNALS__ = {
      invoke: async (cmd, args) => {
        const { value, error } = await window.nativeSide(cmd, JSON.parse(JSON.stringify(args ?? {})))
        if (error) throw error
        return value
      },
      transformCallback: () => 0,
    }
    // Each part has its own core, so they can run at the same time.
    const Real = WebSocket
    window.WebSocket = class extends Real {
      constructor(url) {
        super(url.replace('48765', port))
      }
    }
  }, port)
  const address = await serveWeb(port)
  return { page, native, open: () => page.goto(address), close: () => context.close() }
}

/**
 * WebView2 ignores its environment variables when the application runs as administrator, as everything does on GitHub's
 * machines, and only listens to this. Without being administrator it fails, and the variables are enough.
 */
const POLICY = 'HKLM\\Software\\Policies\\Microsoft\\Edge\\WebView2\\'
const policy = (values) => {
  for (const [key, value] of Object.entries(values)) spawnSync('reg', [...(value ? ['add', POLICY + key, '/t', 'REG_SZ', '/d', value] : ['delete', POLICY + key]), '/v', basename(exe), '/f'])
}
if (exe) process.on('exit', () => policy({ AdditionalBrowserArguments: '', UserDataFolder: '' }))

async function inTauri(data, flags) {
  const debug = await freePort()
  const folder = join(data, 'webview')
  const args = [`--remote-debugging-port=${debug}`, '--mute-audio', '--use-fake-ui-for-media-stream', ...flags.map((f) => (f.includes(' ') ? `${f.replace('=', '="')}"` : f))].join(' ')
  policy({ AdditionalBrowserArguments: args, UserDataFolder: folder })
  const child = start(exe, [], { env: { ...process.env, JARVIS_DATA: data, JARVIS_CORE_TOKEN: token, WEBVIEW2_USER_DATA_FOLDER: folder, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: args }, stdio: 'ignore' })
  const browser = await until(() => chromium.connectOverCDP(`http://127.0.0.1:${debug}`).catch(() => null), 'la ventana no aparece', 60_000)
  const page = await until(() => browser.contexts()[0]?.pages()[0], 'la ventana está vacía')
  return { page, open: async () => {}, close: async () => {
    await browser.close()
    const gone = new Promise((ok) => child.once('exit', ok))
    child.kill()
    await gone
  } }
}

export async function launch(data, flags = [], setup = false) {
  const port = exe ? 48765 : await freePort()
  let core = await startCore(data, port)
  const server = { starts: 0, stop: () => stop(core), start: async () => void (core = await startCore(data, port), server.starts++) }
  const app = await (exe ? inTauri(data, flags) : inChrome(data, port, flags, server))
  const { page } = app
  page.setDefaultTimeout(exe ? 30_000 : 5000) // GitHub's Windows machines draw without a graphics card
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  await app.open()
  await page.waitForSelector('.command input')
  await page.waitForSelector('.infra', { state: 'detached', timeout: 30_000 })
  if (!setup && await caller(page)('setup:pending')) await skipSetup(page)
  if (exe) { // that Windows may be in any language
    await caller(page)('settings:patch', { ui: { language: 'es' } })
    await page.waitForSelector('html[lang=es]', { state: 'attached' })
  }
  return { page, errors, native: app.native, core: { call: caller(page), stop: () => core.kill() }, close: async () => (await app.close(), await stop(core)) }
}
export async function skipSetup(page) {
  await page.click('.setup .skip')
  await page.waitForSelector('.setup', { state: 'detached' })
}
const stop = (child) => new Promise((ok) => (child.exitCode !== null || child.signalCode ? ok() : (child.once('exit', ok), child.kill())))

/** Asks the core directly, as the interface does, over a connection of its own page's making. */
const caller = (page) => (channel, ...args) => page.evaluate(([channel, args]) => window.jarvisCall(channel, ...args), [channel, args])

/** `order` types an order; `ask` also returns JARVIS's next message. `page` is read each time: it changes on a restart. */
export const talk = (page) => {
  const order = async (text) => {
    await page().fill('.command input', text)
    await page().press('.command input', 'Enter')
  }
  const said = () => page().locator('.chat .jarvis')
  const ask = async (text, ms = 15_000) => {
    const before = await said().count()
    await order(text)
    await until(async () => (await said().count()) > before, `sin respuesta a «${text}»`, ms)
    return said().last().innerText()
  }
  return { order, ask }
}

let failed = 0
setTimeout(() => (console.log('FALLO tiempo máximo'), process.exit(1)), 150_000).unref()
export async function step(name, work) {
  const start = Date.now()
  try {
    await work()
    console.log(`ok    ${name} (${Date.now() - start} ms)`)
  } catch (e) {
    failed++
    console.log(`FALLO ${name}: ${e.message.split('\n').slice(0, 6).join('\n')}`)
    if (/Timeout|closed/.test(e.message)) finish() // the interface is gone: the rest would only wait
  }
}
export const finish = () => process.exit(failed ? 1 : 0)
export function check(ok, message) {
  if (!ok) throw new Error(message)
}
/** Waits until `read` returns something truthy, for up to `ms`. */
export async function until(read, message, ms = 15_000) {
  const end = Date.now() + ms * (exe ? 2 : 1) // the slowest of those machines hears a sentence with less than a second to spare
  for (;;) {
    const v = await read()
    if (v) return v
    if (Date.now() > end) throw new Error(typeof message === 'function' ? await message() : message)
    await new Promise((r) => setTimeout(r, 100))
  }
}
