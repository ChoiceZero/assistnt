import { createHash, timingSafeEqual } from 'node:crypto'
import { createServer, type IncomingMessage } from 'node:http'
import type { AddressInfo } from 'node:net'
import { WebSocketServer, type WebSocket } from 'ws'
import { setLanguage, t } from '../shared/i18n'
import { isLocal, PROVIDERS, type ProviderId } from '../shared/providers'
import { SPEECH, SUGGESTED, type LocalModel } from '../shared/models'
import { defaults, merge } from '../shared/settings'
import { CATEGORIES, type AiStatus, type Category, type CoreApi, type CoreChannel, type HostFunction, type HostInfo, type MainEvent, type OpenWindow, type Option, type Settings, type UiCommand } from '../shared/types'
import { fold } from '../shared/text'
import { Assistant } from './ai/assistant'
import { listModels, offered, pullModel, removeModel, type Brain } from './ai/providers'
import { exportData, MAX, readBackup } from './data'
import { Store } from './memory/store'
import { reachHost } from './net'
import { listOptions, setOption } from './options'
import { Routines } from './routines'
import { Skills } from './skills'
import { catalog } from './tools/catalog'
import { newestMail } from './tools/outside'
import { Toolbox } from './tools/toolbox'
import { updates } from './updates'
import { Threads } from './threads'
import { Speech } from './voice/speech'

interface Options { token: string; db: string; speechDir: string; /** Where the speech models that are downloaded go. */ modelsDir?: string; /** Address of SearXNG, if there is one. */ search?: string; /** Where the versions are listed; tests use their own. */ releases?: string; port: number; listen: string; log: (m: string) => void }

const text = (v: unknown, max: number): string => {
  if (typeof v !== 'string' || v.length > max) throw new Error(t`Dato no válido`)
  return v
}
const int = (v: unknown): number => {
  if (!Number.isSafeInteger(v)) throw new Error(t`Dato no válido`)
  return v as number
}
const key = <T extends object>(v: unknown, of: T): keyof T => {
  if (typeof v !== 'string' || !Object.hasOwn(of, v)) throw new Error(t`Dato no válido`)
  return v as keyof T
}
const digest = (v: unknown) => createHash('sha256').update(String(v)).digest()

async function body(req: IncomingMessage, max = 1_000_000): Promise<string> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const c of req) {
    if ((size += c.length) > max) throw new Error(t`Demasiado grande`)
    chunks.push(c)
  }
  return Buffer.concat(chunks).toString('utf8')
}

/** The assistant itself. It never touches the computer: it asks the desktop application, which owns that. */
export async function serve({ token, db, speechDir, modelsDir, search, releases, port, listen, log }: Options): Promise<{ port: number; close: () => Promise<void> }> {
  const allowed = (given: unknown) => timingSafeEqual(digest(given), digest(token))
  const store = new Store(db)
  let client: WebSocket | undefined
  /** Sent by the desktop application on every connection and change. Keys stay in memory only. */
  let host: HostInfo = { apps: [], installed: [], agents: [], phone: false, secrets: {} }

  const send = (m: unknown) => client?.send(JSON.stringify(m))
  const emit = (event: MainEvent) => send({ event })

  let settings: Settings = defaults
  try {
    settings = merge(defaults, JSON.parse(store.get('settings') ?? '{}'))
  } catch {
    log('Los ajustes guardados estaban dañados; se usan los de fábrica.')
  }
  // Whoever comes from a version without the first screen has already set it up.
  if (!store.get('setup')) store.set('setup', store.get('settings') ? 'done' : 'pending')
  /** The computer's language, for whoever has not chosen one. */
  let system = 'es-ES'
  function save(next: Settings): Settings {
    settings = next
    setLanguage(settings.ui.language, system)
    store.set('settings', JSON.stringify(settings))
    emit({ type: 'settings', settings })
    return settings
  }

  const baseUrl = (id: ProviderId) => (settings.ai.baseUrl[id] || PROVIDERS[id].baseUrl).replace(/\/+$/, '')
  /** A key only ever goes to the server it was entered for. */
  function secret(id: string, server: string): string | undefined {
    const saved = Object.hasOwn(host.secrets, id) ? host.secrets[id] : undefined
    return saved?.host === server ? saved?.value : undefined
  }
  const providerKey = (id: ProviderId) => (URL.canParse(baseUrl(id)) ? secret(id, new URL(baseUrl(id)).origin) : undefined)
  function brain(id = settings.ai.provider): Brain {
    const p = PROVIDERS[id]
    const url = baseUrl(id)
    return { kind: p.kind, baseUrl: url, model: settings.ai.model[id] || p.model || '', key: providerKey(id), local: isLocal(url), ask: (task, signal) => onHost('agent_chat', { agent: url.slice(4), task }, signal) }
  }

  /** The models of every engine of this computer that answers, and the ones Ollama can download. */
  async function brains(): Promise<LocalModel[]> {
    const ids = (Object.keys(PROVIDERS) as ProviderId[]).filter((id) => isLocal(PROVIDERS[id].baseUrl) && !PROVIDERS[id].agent && (id !== 'custom' || settings.ai.baseUrl.custom))
    const lists = await Promise.all(ids.map(async (id): Promise<LocalModel[]> => {
      const b = brain(id)
      const models = await offered(b, 2000).catch(() => null)
      if (!models) return []
      const has = (name: string) => models.some((m) => m.name === name)
      const wanted = has(b.model) ? b.model : `${b.model}:latest`
      const own = id === 'ollama'
      return [
        ...models.map((m) => ({ kind: 'ia' as const, provider: id, id: m.name, bytes: m.bytes, ready: true, active: settings.ai.provider === id && m.name === wanted, removable: own, onlyTalks: m.onlyTalks })),
        ...(own ? Object.entries(SUGGESTED).filter(([name]) => !has(name)).map(([name, bytes]) => ({ kind: 'ia' as const, provider: id, id: name, bytes, ready: false, active: false, removable: false })) : []),
      ]
    }))
    return lists.flat()
  }
  let pulling = ''
  /** Answers at once: how it goes arrives in events. */
  function pull(model: string, work: (progress: (status: string, percent: number) => void) => Promise<void>): void {
    if (pulling) throw new Error(t`Espera a que termine la descarga de ${pulling}.`)
    pulling = model
    let last = 0
    work((status, percent) => {
      if (Date.now() - last < 250) return
      last = Date.now()
      emit({ type: 'pull', model, status, percent, done: false })
    }).finally(() => (pulling = '')).then(
      () => emit({ type: 'pull', model, status: t`Descarga completa`, percent: 100, done: true }),
      (e: Error) => emit({ type: 'pull', model, status: '', percent: 0, done: true, error: e.message }),
    )
  }

  /** Requests answered by the application: camera, panels, confirmations and everything done on the computer. */
  const waiting = new Map<number, { resolve: (v: string) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }>()
  let nextId = 0
  function ui(name: UiCommand, arg = '', timeout = 60_000, signal?: AbortSignal): Promise<string> {
    return new Promise((resolve, reject) => {
      if (!client) return reject(new Error(t`La aplicación de escritorio no está conectada.`))
      const id = ++nextId
      const timer = setTimeout(() => {
        waiting.delete(id)
        reject(new Error(t`La aplicación no ha respondido a tiempo.`))
      }, timeout)
      waiting.set(id, { resolve, reject, timer })
      signal?.addEventListener('abort', () => {
        if (!waiting.delete(id)) return
        clearTimeout(timer)
        emit({ type: 'dismiss', id })
        reject(new Error(t`Detenida.`))
      }, { once: true })
      emit({ type: 'command', id, name, arg })
    })
  }
  /** The application stops an agent after 15 minutes, so it always answers before this gives up. */
  const onHost = (fn: HostFunction, args: Record<string, string> = {}, signal?: AbortSignal) => ui('host', JSON.stringify({ fn, args }), 16 * 60_000, signal)
  let asking: Promise<boolean> = Promise.resolve(false)
  /** One question at a time: a routine must not cover what the user is being asked. */
  function confirm(question: string, signal: AbortSignal): Promise<boolean> {
    return (asking = asking.then(() => signal.aborted ? false
      : ui('confirm', question, (settings.supervision.waitS + 5) * 1000, signal).then((v) => v === 'yes', () => false)))
  }

  const notice = (text: string) => emit({ type: 'notice', text })
  const speech = new Speech(speechDir, () => settings.voice, () => secret('elevenlabs', 'api.elevenlabs.io'), notice, log, modelsDir)
  const memoryChanged = () => emit({ type: 'memory' })
  const mailbox = () => {
    const { server, user } = settings.email
    const pass = secret('email', server)
    return server && user && pass ? { server: reachHost(server), user, pass } : undefined
  }
  const painter = () => {
    const { provider, model } = settings.images
    const key = provider && providerKey(provider)
    return provider && key ? { provider, baseUrl: baseUrl(provider), key, model } : undefined
  }
  const threads = new Threads(store, () => settings.ai.keepThreads, () => emit({ type: 'threads' }))
  function openThread(id: number): void {
    const { messages } = threads.open(id)
    assistant.open(messages)
    emit({ type: 'thread', messages })
  }
  /** Forgets the conversations that nobody has kept. */
  function startOver(): void {
    threads.load()
    assistant.open(threads.current.messages)
    emit({ type: 'threads' })
  }
  const skills = new Skills(store, () => emit({ type: 'skills' }))
  const usable = () => skills.all().filter((s) => s.enabled)
  async function aiStatus(): Promise<AiStatus> {
    const id = settings.ai.provider
    const b = brain()
    const base = { provider: id, local: b.local, model: b.model, hasKey: !!b.key }
    if (b.kind === 'cli') {
      const online = host.agents.includes(b.baseUrl.slice(4))
      return { ...base, online, model: PROVIDERS[id].label, models: [], modelReady: online, detail: online ? t`Listo` : t`No encuentro ese programa en tu ordenador.` }
    }
    try {
      const models = await listModels(b)
      const modelReady = !!b.model && (models.includes(b.model) || models.includes(`${b.model}:latest`))
      const detail = modelReady ? t`Listo` : !b.model ? t`Elige un modelo.` : id === 'ollama' ? t`El modelo ${b.model} no está descargado. Pulsa «Descargar».` : t`El proveedor no ofrece ${b.model}.`
      return { ...base, online: true, detail, models, modelReady }
    } catch (e) {
      return { ...base, online: false, detail: (e as Error).message, models: [], modelReady: false }
    }
  }
  function setOne(path: string, value: string | null): Option {
    save(setOption(settings, speech.status(), path, value))
    return listOptions(settings, speech.status()).find((o) => o.path === path)!
  }
  const list = catalog({ skills, aiStatus, speech: () => speech.status(), setOne, updates: () => updates(store, 'now', releases), store, threads, openThread, onHost, installed: () => host.agents, authorised: () => host.apps, phone: () => host.phone, search: () => search, mailbox, painter, routines: () => routines, settings: () => settings, patch: (p) => save(merge(settings, p)), ui, memoryChanged })
  const tools = new Toolbox(list)
  const shared = { store, settings: () => settings, apps: () => host.apps, programs: () => host.installed, skills: usable, brain, emit, confirm, log }
  const assistant = new Assistant({ ...shared, grew: () => threads.grew(), tools, routines: () => routines.all().map((r) => r.name) })
  assistant.open(threads.current.messages)
  const routines: Routines = new Routines({
    ...shared,
    // One cannot start or write others, nor change the conversation the user is in. Nor install anything or change the settings: it may run without anybody watching.
    assistant: new Assistant({ ...shared, tools: new Toolbox(list.filter((tool) => tool.group !== 'rutinas' && tool.group !== 'conversaciones' && !['manage_skill', 'agent_plugins', 'manage_apps', 'set_option'].includes(tool.name))), level: () => routines.level }),
    connected: () => !!client,
    newestMail: async (about) => {
      const box = mailbox()
      return box && newestMail(box, about)
    },
    openApps: async () => (JSON.parse(await onHost('window_list')) as OpenWindow[]).map((w) => w.app),
  })
  const clock = setInterval(() => void routines.tick().catch((e: Error) => log(`Rutinas: ${e.message}`)), 10_000)

  /** What is asked for from a panel, in the same history as the rest. */
  async function byHand(tool: string, fn: HostFunction, args: Record<string, string>): Promise<string> {
    const { wipes } = store
    // What was running when the user erased everything must not leave a trace afterwards.
    const note = (ok: boolean, result: string) => void (wipes === store.wipes && store.logAction(tool, args, ok, result))
    try {
      const out = await onHost(fn, args)
      note(true, out)
      return out
    } catch (e) {
      note(false, (e as Error).message)
      throw e
    }
  }

  const handlers: { [K in CoreChannel]: (...args: Parameters<CoreApi[K]>) => ReturnType<CoreApi[K]> | Promise<ReturnType<CoreApi[K]>> } = {
    'settings:get': () => settings,
    'settings:patch': (patch) => save(merge(settings, patch)),
    'settings:reset': () => save(defaults),
    'options:list': () => listOptions(settings, speech.status()),
    'options:set': (path, value) => setOne(text(path, 100), value === null ? null : text(value, 4000)),
    'assistant:send': (said) => {
      const order = text(said, 8000)
      store.countOrder()
      return assistant.handle(order)
    },
    'assistant:cancel': () => {
      assistant.cancel()
      routines.cancel()
    },
    'threads:list': (query) => threads.list(text(query, 200)),
    'threads:open': (id) => {
      assistant.cancel()
      openThread(int(id))
    },
    'threads:keep': (id, on) => void threads.keep(int(id), on === true),
    'threads:remove': (id) => {
      const open = threads.current.id === int(id)
      if (open) assistant.cancel()
      threads.remove(id)
      if (open) openThread(0)
    },
    'ai:status': aiStatus,
    'ai:pull': (model) => {
      if (!/^[\w.\-/]+(:[\w.-]+)?$/.test(text(model, 200))) throw new Error(t`El nombre del modelo no es válido.`)
      pull(model, (progress) => pullModel(baseUrl('ollama'), model, progress))
    },
    'models:list': async () => [...(await brains()), ...speech.list()],
    'models:remove': async (kind, id) => {
      if (kind !== 'ia') return speech.remove(text(id, 200))
      const url = baseUrl('ollama') // the one that is asked, though the setting changes meanwhile
      const m = (await brains()).find((m) => m.removable && m.id === id)
      if (!m) throw new Error(t`Dato no válido`)
      // Asked again: another one may have been chosen while the engines were answering.
      const now = brain('ollama').model
      if (settings.ai.provider === 'ollama' && [now, `${now}:latest`].includes(m.id)) throw new Error(t`Ese modelo está en uso. Elige otro antes de borrarlo.`)
      await removeModel(url, m.id)
    },
    'speech:pull': (id) => {
      const file = key(id, SPEECH)
      if (!modelsDir) throw new Error(t`Dato no válido`)
      pull(file, (progress) => speech.pull(file, (percent) => progress('', percent)))
    },
    'speech:status': () => speech.status(),
    'speech:voices': () => speech.voices(),
    'speech:transcribe': (wav) => speech.transcribe(new Uint8Array(Buffer.from(text(wav, 6_000_000), 'base64')).buffer),
    'speech:synthesize': async (said) => Buffer.from(await speech.synthesize(text(said, 2000))).toString('base64'),
    'memory:list': (query) => (text(query, 200).trim() ? store.search(query) : store.list()),
    'memory:save': (category, fact) => {
      store.save(key(category, CATEGORIES) as Category, text(fact, 1000))
      memoryChanged()
    },
    'memory:update': (id, fact, done) => {
      store.update(int(id), text(fact, 1000), done === true)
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
    'tools:list': () => tools.list(),
    'agents:run': (agent, task) => byHand('delegate_to_agent', 'agent_run', { agent: text(agent, 40), task: text(task, 8000) }),
    'apps:manage': (action, name, source) => byHand('manage_apps', 'apps_manage', { action: text(action, 20), name: text(name, 200).trim(), source: text(source, 20) }),
    'agents:extend': (agent, kind, action, name) => byHand('agent_plugins', 'agent_extend', { agent: text(agent, 40), kind: text(kind, 20), action: text(action, 20), name: text(name, 200).trim() }),
    'skills:list': () => skills.all(),
    'skills:save': (old, skill) => void skills.save(text(old, 100), skill),
    'skills:remove': (name) => skills.remove(text(name, 100)),
    'routines:list': () => routines.all(),
    'routines:save': (id, r) => void routines.save(int(id), r),
    'routines:remove': (id) => routines.remove(int(id)),
    'routines:run': (id) => routines.run(int(id)),
    'app:hello': (zone, lang) => {
      new Intl.DateTimeFormat(text(lang, 40), { timeZone: text(zone, 60) }) // throws if either does not exist
      process.env.TZ = zone
      system = lang
      setLanguage(settings.ui.language, system)
    },
    'app:opened': () => {
      assistant.cancel()
      startOver() // the container keeps running with the window closed, but a new day is a new conversation
      routines.opened()
    },
    'setup:pending': () => store.get('setup') === 'pending',
    'updates:list': (when) => {
      if (!['stored', 'daily', 'now'].includes(when)) throw new Error(t`Dato no válido`)
      return updates(store, when, releases)
    },
    'stats:get': () => ({ ...store.stats(), routines: routines.all().length }),
    'data:export': () => exportData({ settings, memories: store.list(), routines: routines.all(), skills: skills.all(), threads: store.threads() }),
    'data:import': (file, replace) => {
      const backup = readBackup(text(file, MAX), settings)
      const kept = replace === true ? [] : routines.all().map(({ running: _, ...r }) => r)
      const next = Math.max(0, ...kept.map((r) => r.id))
      const added = backup.routines.filter((r) => !kept.some((k) => fold(k.name) === fold(r.name))).map((r) => ({ ...r, id: next + r.id }))
      if (kept.length + added.length > 100) throw new Error(t`Ya hay cien rutinas.`)
      let memories = 0
      let restored = 0
      let learned = 0
      routines.cancel()
      store.transaction(() => {
        if (replace === true) store.clearMemories()
        for (const m of backup.memories) memories += Number(store.restore(m))
        store.set('routines', JSON.stringify([...kept, ...added]))
        if (replace === true) store.set('settings', JSON.stringify(backup.settings))
        if (replace === true) store.set('skills', null)
        learned = skills.restore(backup.skills)
        restored = threads.restore(backup.threads)
      })
      if (replace === true) save(backup.settings)
      routines.load()
      memoryChanged()
      emit({ type: 'threads' })
      return { memories, routines: added.length, skills: learned, threads: restored }
    },
    'data:clear': () => {
      assistant.cancel()
      routines.cancel()
      store.wipe()
      startOver()
      emit({ type: 'skills' })
      store.set('setup', 'pending')
      save(defaults)
      routines.load()
      memoryChanged()
    },
    'setup:done': () => store.set('setup', 'done'),
    'ui:result': (id, ok, value) => {
      const w = waiting.get(int(id))
      if (!w) return
      waiting.delete(id)
      clearTimeout(w.timer)
      // Whoever waits always hears something, even when the answer is not valid.
      const fits = typeof value === 'string' && value.length <= 300_000
      if (ok && fits) w.resolve(value)
      else w.reject(new Error(fits ? value : t`Dato no válido`))
    },
    'log:error': (message) => log(`Interfaz: ${text(message, 4000)}`),
  }

  async function answer(raw: string, reply: (m: unknown) => void): Promise<void> {
    let id: unknown
    try {
      const m = JSON.parse(raw) as { id: unknown; channel: unknown; args: unknown[] }
      id = m.id
      const handler = handlers[key(m.channel, handlers)] as (...a: unknown[]) => unknown
      reply({ id, ok: true, value: await handler(...(Array.isArray(m.args) ? m.args : [])) })
    } catch (e) {
      reply({ id, ok: false, error: (e as Error).message })
    }
  }

  const server = createServer(async (req, res) => {
    const end = (status: number, data = '') => res.writeHead(status, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) }).end(data)
    if (req.method === 'GET' && req.url === '/health') return end(200, '{"name":"jarvis-core"}')
    // The application's native side sends the keys here, so the interface never sees them.
    if (req.method !== 'POST' || (req.url !== '/host' && req.url !== '/call')) return end(404)
    if (!allowed(req.headers.authorization?.replace(/^Bearer /, ''))) return end(401)
    try {
      // Until the window opens and says it, only the command line knows the language of the computer.
      const spoken = req.headers['accept-language']
      if (req.url === '/call' && spoken && !client) try {
        setLanguage(settings.ui.language, (system = Intl.getCanonicalLocales(spoken)[0]))
      } catch { /* «C», for example, is not one */ }
      // The command line: one question and its answer, without taking the place of the open window.
      if (req.url === '/call') return await answer(await body(req), (m) => end(200, JSON.stringify(m)))
      const h = JSON.parse(await body(req)) as HostInfo
      if (!Array.isArray(h.apps) || !Array.isArray(h.agents) || typeof h.phone !== 'boolean' || typeof h.secrets !== 'object' || !h.secrets) throw new Error(t`Dato no válido`)
      host = { ...h, installed: Array.isArray(h.installed) ? h.installed : [] } // an older application does not send it
      end(204)
    } catch {
      end(400)
    }
  })
  /** Without its window nothing of what was in progress can finish. */
  function leave(): void {
    client = undefined
    assistant.cancel()
    routines.cancel()
    for (const w of waiting.values()) (clearTimeout(w.timer), w.reject(new Error(t`La aplicación se ha desconectado.`)))
    waiting.clear()
  }
  const sockets = new WebSocketServer({ server, maxPayload: 64_000_000 })
  sockets.on('connection', (ws) => {
    const reply = (m: unknown) => ws.readyState === ws.OPEN && ws.send(JSON.stringify(m))
    const late = setTimeout(() => ws.close(4001), 5000)
    ws.on('error', (e) => log(`Conexión: ${e.message}`))
    // Any web page can open a socket to this computer: nothing happens until the first message proves who it is.
    ws.once('message', (first) => {
      clearTimeout(late)
      if (!allowed(first)) return ws.close(4001)
      const old = client
      if (old) (leave(), old.close(4000))
      client = ws
      ws.on('message', (m) => void answer(String(m), reply))
      reply({ ready: true })
    })
    ws.on('close', () => {
      clearTimeout(late)
      if (client === ws) leave()
    })
  })
  await new Promise<void>((ok, fail) => server.once('error', fail).listen(port, listen, ok))
  return {
    port: (server.address() as AddressInfo).port,
    close: async () => {
      clearInterval(clock)
      assistant.cancel()
      routines.cancel()
      speech.stop()
      sockets.clients.forEach((c) => c.terminate())
      server.closeAllConnections()
      await new Promise((ok) => server.close(ok))
      store.close()
    },
  }
}
