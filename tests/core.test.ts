import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import WebSocket from 'ws'
import { serve } from '../core/server'
import type { MainEvent } from '../shared/types'

const token = 'x'.repeat(32)
let core: Awaited<ReturnType<typeof serve>>
let search: Server
/** What the search and AI servers were asked. */
const seen: { url: string; key?: string; body: string }[] = []
let base: string

beforeAll(async () => {
  search = createServer(async (req, res) => {
    let body = ''
    for await (const c of req) body += c
    seen.push({ url: req.url!, key: req.headers.authorization, body })
    const answer = req.url!.startsWith('/search') ? { results: [{ title: 'Faro', url: 'https://a.b', content: 'Un  faro' }] }
      : req.url!.endsWith('/images/generations') ? { data: [{ b64_json: 'aW1n' }] } : { choices: [{ message: { content: 'Hola.' } }] }
    res.setHeader('content-type', 'application/json').end(JSON.stringify(answer))
  })
  await new Promise<void>((ok) => search.listen(0, '127.0.0.1', ok))
  base = `http://127.0.0.1:${(search.address() as AddressInfo).port}`
  core = await serve({ token, db: ':memory:', speechDir: 'no-existe', search: base, port: 0, listen: '127.0.0.1', log: () => {} })
})
const open: WebSocket[] = []
afterEach(() => open.splice(0).forEach((w) => w.close()))
afterAll(async () => (await core.close(), search.close()))

/** A stand-in for the desktop application. `act` answers what the core asks of the computer. */
async function client(act: (fn: string, args: Record<string, string>) => string = () => '', confirm = 'yes') {
  const ws = new WebSocket(`ws://127.0.0.1:${core.port}`)
  open.push(ws)
  const events: MainEvent[] = []
  const waiting = new Map<number, (m: { ok: boolean; value: any; error: string }) => void>()
  let id = 0
  const call = (channel: string, ...args: unknown[]) => new Promise<any>((resolve, reject) => {
    waiting.set(++id, (m) => (m.ok ? resolve(m.value) : reject(new Error(m.error))))
    ws.send(JSON.stringify({ id, channel, args }))
  })
  await new Promise((ok) => ws.once('open', ok))
  ws.send(token)
  await new Promise((ok) => ws.once('message', ok))
  ws.on('message', (raw) => {
    const m = JSON.parse(String(raw))
    if (!m.event) return waiting.get(m.id)?.(m)
    events.push(m.event)
    if (m.event.type !== 'command') return
    const { id, name, arg } = m.event
    if (name === 'confirm') return void call('ui:result', id, true, confirm)
    const { fn, args } = JSON.parse(arg)
    try {
      void call('ui:result', id, true, act(fn, args))
    } catch (e) {
      void call('ui:result', id, false, (e as Error).message)
    }
  })
  return { ws, call, events, waiting }
}
const tell = (host: object, key = token) => fetch(`http://127.0.0.1:${core.port}/host`, {
  method: 'POST', headers: { authorization: `Bearer ${key}` }, body: JSON.stringify({ apps: [], installed: [], agents: [], phone: false, secrets: {}, ...host }),
}).then((r) => r.status)

describe('puerta del contenedor', () => {
  it('no atiende a quien no tiene la clave', async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${core.port}`)
    ws.on('open', () => ws.send('otra'))
    expect(await new Promise((ok) => ws.once('close', ok))).toBe(4001)
    expect(await tell({}, 'otra')).toBe(401)
    expect(await tell({ secrets: null })).toBe(400)
    expect(await tell({})).toBe(204)
  })
  it('la aplicación nueva sustituye a la anterior', async () => {
    const old = await client()
    const closed = new Promise((ok) => old.ws.once('close', ok))
    await client()
    expect(await closed).toBe(4000)
  })
  it('rechaza canales que no existen y sobrevive a la basura', async () => {
    const c = await client()
    await expect(c.call('toString')).rejects.toThrow('no válido')
    c.ws.send('{')
    expect((await c.call('settings:get')).mode).toBe('normal')
  })
})

describe('el ordenador se maneja a través de la aplicación', () => {
  it('ejecuta, devuelve el resultado real y lo registra', async () => {
    const act = vi.fn((_fn: string, a: Record<string, string>) => `He abierto ${a.name}.`)
    const c = await client(act)
    expect(await c.call('assistant:send', 'abre la calculadora')).toMatchObject({ text: 'He abierto calculadora.' })
    expect(act).toHaveBeenCalledWith('open_app', { name: 'calculadora' })
    expect((await c.call('actions:list'))[0]).toMatchObject({ tool: 'open_app', ok: true })
  })
  it('cuenta el fallo tal cual', async () => {
    const c = await client(() => { throw new Error('No está.') })
    expect(await c.call('assistant:send', 'abre la calculadora')).toMatchObject({ text: 'No está.', error: true })
  })
  it('teléfono: explica qué falta, y tocar pide permiso', async () => {
    await tell({})
    const act = vi.fn((fn: string) => (fn === 'phone_look' ? '{"elements":[{"label":"Enviar"},{"label":"Enviar"}]}' : 'Hecho.'))
    let c = await client(act, 'no')
    expect((await c.call('assistant:send', 'mira el móvil')).text).toContain('falta adb')
    await tell({ phone: true })
    expect((await c.call('assistant:send', 'mira el móvil')).text).toBe('En la pantalla del teléfono hay 1 elementos.\nEnviar')
    expect((await c.call('assistant:send', 'toca Enviar en el móvil')).text).toContain('Cancelado')
    expect(act).toHaveBeenCalledTimes(1)
    c = await client(act)
    expect((await c.call('assistant:send', 'toca Enviar en el móvil')).text).toBe('Hecho.')
    expect(act).toHaveBeenLastCalledWith('phone_act', { action: 'tocar', target: 'Enviar' })
  })
  it('ventanas: lee por nombres, y pulsar pide permiso y no cambia de ventana mientras tanto', async () => {
    const act = vi.fn((fn: string, _a: Record<string, string>) => (fn === 'pc_look' ? '{"title":"Nota","elements":[{"label":"Guardar","kind":"botón"}]}' : fn === 'pc_find' ? '{"id":"#7","title":"Nota"}' : 'Hecho.'))
    let c = await client(act, 'no')
    expect((await c.call('assistant:send', 'mira la pantalla')).text).toBe('En «Nota» hay 1 elementos.\nGuardar (botón)')
    expect((await c.call('assistant:send', 'pulsa Guardar')).text).toContain('Cancelado')
    expect(act.mock.calls.some(([fn]) => fn === 'pc_act')).toBe(false)
    c = await client(act)
    await c.call('assistant:send', 'pulsa Guardar (botón)')
    expect(act).toHaveBeenLastCalledWith('pc_act', { action: 'pulsar', target: 'Guardar', window: '#7' })
  })
  it('apagar pide permiso; suspender, no', async () => {
    const act = vi.fn((_fn: string, _a: Record<string, string>) => 'Hecho.')
    const c = await client(act, 'no')
    expect((await c.call('assistant:send', 'apaga el ordenador')).text).toContain('Cancelado')
    expect(act).not.toHaveBeenCalled()
    await c.call('assistant:send', 'suspende el ordenador')
    expect(act).toHaveBeenLastCalledWith('power', { action: 'suspender' })
  })
  it('Claude Code como cerebro: recibe la conversación, no herramientas', async () => {
    await tell({ agents: ['claude'] })
    const act = vi.fn((_: string, _a: Record<string, string>) => 'Buenas tardes.')
    const c = await client(act)
    await c.call('settings:patch', { ai: { provider: 'claudecode' } })
    expect(await c.call('ai:status')).toMatchObject({ online: true, modelReady: true, local: false })
    expect((await c.call('assistant:send', 'cuéntame algo')).text).toBe('Buenas tardes.')
    expect(act.mock.calls[0][0]).toBe('agent_chat')
    expect(act.mock.calls[0][1]).toMatchObject({ agent: 'claude', task: expect.stringMatching(/J\.A\.R\.V\.I\.S\.[\s\S]*Usuario: [\s\S]*cuéntame algo/) })
    await c.call('settings:reset')
  })
})

it('lo que esperaba una respuesta siempre termina: si no vale, si se cancela o si llega otra ventana', async () => {
  const c = await client()
  c.ws.removeAllListeners('message')
  let asked = (_: { id: number; name: string }) => {}
  const gone: number[] = []
  c.ws.on('message', (raw) => {
    const m = JSON.parse(String(raw))
    if (!m.event) return c.waiting.get(m.id)?.(m)
    if (m.event.type === 'command') asked(m.event)
    if (m.event.type === 'dismiss') gone.push(m.event.id)
  })
  const next = () => new Promise<{ id: number; name: string }>((ok) => (asked = ok))
  let question = next()
  let reply = c.call('assistant:send', 'abre la calculadora')
  void c.call('ui:result', (await question).id, true, 'x'.repeat(300_001))
  expect(await reply).toMatchObject({ text: 'Dato no válido', error: true })

  await c.call('memory:save', 'personal', 'Mi gato se llama Lino')
  question = next()
  reply = c.call('assistant:send', 'olvida gato')
  const { id, name } = await question
  expect(name).toBe('confirm')
  await c.call('assistant:cancel')
  await reply
  expect(gone).toEqual([id])
  expect(await c.call('memory:list', 'gato')).toHaveLength(1)
  await c.call('memory:clear')

  question = next()
  void c.call('assistant:send', 'abre la calculadora')
  await question
  const other = await client(() => 'Abierta.')
  expect((await other.call('actions:list'))[0]).toMatchObject({ tool: 'open_app', ok: false, result: 'Cancelado.' })
})

it.each([
  ['por una orden', 'assistant:send', ['abre la calculadora']], ['desde un panel', 'agents:extend', ['claude', 'plugin', 'listar', '']],
])('lo que estaba en marcha al borrarlo todo no deja rastro: %s', async (_, channel, args) => {
  await tell({ agents: ['claude'] })
  const c = await client()
  c.ws.removeAllListeners('message')
  let asked = (_: { id: number }) => {}
  c.ws.on('message', (raw) => {
    const m = JSON.parse(String(raw))
    if (!m.event) return c.waiting.get(m.id)?.(m)
    if (m.event.type === 'command') asked(m.event)
  })
  const question = new Promise<{ id: number }>((ok) => (asked = ok))
  const reply = c.call(channel, ...args)
  const { id } = await question
  await c.call('data:clear')
  await c.call('ui:result', id, true, 'Abierta.')
  await reply
  expect(await c.call('actions:list')).toEqual([])
})

it('una orden nueva detiene al agente que hace de cerebro', async () => {
  await tell({ agents: ['claude'] })
  const c = await client()
  await c.call('settings:patch', { ai: { provider: 'claudecode' } })
  c.ws.removeAllListeners('message')
  const seen: string[] = []
  c.ws.on('message', (raw) => {
    const m = JSON.parse(String(raw))
    if (!m.event) return c.waiting.get(m.id)?.(m)
    if (m.event.type === 'command' || m.event.type === 'dismiss') seen.push(`${m.event.type} ${m.event.id}`)
  })
  const first = c.call('assistant:send', 'cuéntame algo largo')
  await vi.waitFor(() => expect(seen).toHaveLength(1))
  await c.call('assistant:send', 'qué hora es')
  expect((await first).text).toBe('')
  expect(seen).toEqual([seen[0], seen[0].replace('command', 'dismiss')])
  await c.call('settings:reset')
})

it('olvidar borra el recuerdo que se confirmó, o ninguno', async () => {
  const c = await client()
  await c.call('memory:save', 'personal', 'Mi gato se llama Lino')
  const [m] = await c.call('memory:list', 'gato')
  let during = () => c.call('memory:update', m.id, 'Mi gato se llama Nilo', false)
  c.ws.removeAllListeners('message')
  c.ws.on('message', async (raw) => {
    const { event, id, ok, value, error } = JSON.parse(String(raw))
    if (!event) return c.waiting.get(id)?.({ ok, value, error })
    if (event.name !== 'confirm') return
    await during()
    void c.call('ui:result', event.id, true, 'yes')
  })
  expect((await c.call('assistant:send', 'olvida gato')).text).toContain('No he borrado nada')
  during = async () => {}
  expect((await c.call('assistant:send', 'olvida gato')).text).toBe('Olvidado: Mi gato se llama Nilo')
  expect(await c.call('memory:list', 'gato')).toEqual([])
})

it('una rutina ejecuta sus pasos, cuenta cada resultado y respeta su supervisión', async () => {
  const act = vi.fn((_: string, a: Record<string, string>) => `He abierto ${a.name}.`)
  const c = await client(act, 'no')
  const ends = async (n: number) => vi.waitFor(() => expect(c.events.filter((e) => e.type === 'tool' && e.name === 'routine' && e.status !== 'running')).toHaveLength(n))
  await c.call('app:hello', 'Atlantic/Canary', 'es-ES')
  expect(process.env.TZ).toBe('Atlantic/Canary')
  await expect(c.call('app:hello', 'Marte/Olympus', 'es-ES')).rejects.toThrow()
  await c.call('routines:save', 0, { name: 'Mañana', steps: ['di Hola', 'abre la calculadora', 'rutina mañana'], trigger: { type: 'start' } })
  await expect(c.call('routines:save', 0, { name: 'mañana', steps: ['x'], trigger: { type: 'manual' } })).rejects.toThrow('Ya hay')
  expect((await c.call('assistant:send', 'mañana')).text).toBe('En marcha: Mañana.')
  await ends(1)
  const said = () => c.events.flatMap((e) => (e.type === 'routine' ? [e.reply.text] : []))
  expect(said()).toEqual(['Hola', 'He abierto calculadora.', 'La herramienta «run_routine» no existe.'])
  const [r] = await c.call('routines:list')
  expect(r).toMatchObject({ running: false, last: { ok: false } })

  await c.call('routines:save', r.id, { ...r, steps: ['abre la calculadora'], level: 'preguntar' })
  await c.call('app:opened')
  await ends(2)
  expect(act).toHaveBeenCalledTimes(1)
  expect(said().at(-1)).toContain('Cancelado')

  expect((await c.call('assistant:send', 'cada 5 minutos abre la calculadora')).text).toContain('Cancelado')
  await c.call('settings:patch', { supervision: { level: 'aceptar' } })
  expect((await c.call('assistant:send', 'cada 5 minutos abre la calculadora')).text).toContain('Cada 5 minutos')
  expect(await c.call('routines:list')).toHaveLength(2)

  await c.call('routines:save', r.id, { ...r, steps: ['espera 50 minutos', 'abre la calculadora'] })
  await c.call('routines:run', r.id)
  await expect(c.call('routines:run', r.id)).rejects.toThrow('Ya hay una rutina')
  await c.call('assistant:cancel')
  await ends(3)
  expect(act).toHaveBeenCalledTimes(1)
  await c.call('settings:reset')
  for (const { id } of await c.call('routines:list')) await c.call('routines:remove', id)
})

it('al volver a abrir la aplicación, la IA no recuerda la conversación anterior', async () => {
  const c = await client()
  await c.call('settings:patch', { ai: { provider: 'custom', baseUrl: { custom: base }, model: { custom: 'm' } } })
  await c.call('assistant:send', 'mi número secreto es el siete')
  await c.call('assistant:send', 'cuéntame algo')
  expect(seen.at(-1)!.body).toContain('secreto')
  await c.call('app:opened')
  await c.call('assistant:send', 'cuéntame algo')
  expect(seen.at(-1)!.body).not.toContain('secreto')
  await c.call('settings:reset')
})

describe('hilos', () => {
  const opened = (c: Awaited<ReturnType<typeof client>>) => c.events.filter((e) => e.type === 'thread').at(-1)!.messages.map((m) => m.content)
  const start = async () => {
    const c = await client()
    await c.call('data:clear')
    await c.call('settings:patch', { ai: { provider: 'custom', baseUrl: { custom: base }, model: { custom: 'm' } } })
    return c
  }

  it('cada conversación recuerda solo lo suyo, y se puede volver a ella', async () => {
    const c = await start()
    await c.call('assistant:send', 'háblame de faros')
    expect(await c.call('assistant:send', 'nueva conversación')).toMatchObject({ text: 'Conversación nueva. Dime.' })
    expect(opened(c)).toEqual([])
    await c.call('assistant:send', 'háblame de barcos')
    expect(seen.at(-1)!.body).not.toContain('faros')
    expect((await c.call('threads:list', '')).map((x: any) => [x.title, x.current, x.kept])).toEqual([['háblame de barcos', true, false], ['háblame de faros', false, false]])
    expect((await c.call('assistant:send', 'abre la conversación sobre FAROS')).text).toBe('Seguimos con «háblame de faros».')
    expect(opened(c)).toEqual(['háblame de faros', 'Hola.'])
    await c.call('assistant:send', 'y qué más')
    expect(seen.at(-1)!.body).toContain('háblame de faros')
    expect(seen.at(-1)!.body).not.toMatch(/barcos|abre la conversación/)
    expect((await c.call('assistant:send', 'abre la conversación sobre trenes')).error).toBe(true)
  })
  it('al volver a abrir JARVIS solo quedan las conservadas', async () => {
    const c = await start()
    expect((await c.call('assistant:send', 'guarda esta conversación')).text).toContain('vacía')
    await c.call('assistant:send', 'uno')
    await c.call('assistant:send', 'guarda esta conversación')
    await c.call('threads:open', 0)
    await c.call('assistant:send', 'dos')
    await c.call('app:opened')
    const [kept, ...rest] = await c.call('threads:list', '')
    expect([kept.title, kept.current, rest]).toEqual(['uno', false, []])
    await c.call('threads:open', kept.id)
    expect(opened(c).slice(0, 2)).toEqual(['uno', 'Hola.'])
    await c.call('threads:keep', kept.id, false)
    await c.call('app:opened')
    expect(await c.call('threads:list', '')).toEqual([])
  })
  it('conservarlas todas, borrar la abierta, copia y borrado de los datos', async () => {
    const c = await start()
    await c.call('settings:patch', { ai: { keepThreads: true } })
    await c.call('assistant:send', 'uno')
    const file = await c.call('data:export')
    expect((await c.call('data:import', file, false)).threads).toBe(0)
    const copy = JSON.parse(file)
    copy.threads[0].messages.push({ role: 'user', content: 'dos' }, { role: 'assistant', content: 'Hola.' })
    expect((await c.call('data:import', JSON.stringify(copy), false)).threads).toBe(0) // the same one, further on
    copy.threads[0].messages[1].content = 'Otra respuesta.'
    expect((await c.call('data:import', JSON.stringify(copy), false)).threads).toBe(1)
    await c.call('threads:remove', (await c.call('threads:list', 'otra respuesta'))[0].id)
    const [{ id }] = await c.call('threads:list', '')
    await c.call('threads:remove', id)
    expect(opened(c)).toEqual([])
    await expect(c.call('threads:open', id)).rejects.toThrow('ya no existe')
    expect((await c.call('data:import', file, false)).threads).toBe(1)
    await c.call('app:opened')
    expect((await c.call('threads:list', 'hola')).map((x: any) => x.title)).toEqual(['uno'])
    await c.call('data:clear')
    expect(await c.call('threads:list', '')).toEqual([])
  })
  it('una rutina no toca la conversación abierta', async () => {
    const c = await start()
    await c.call('routines:save', 0, { name: 'Prueba', steps: ['háblame de trenes', 'nueva conversación'], trigger: { type: 'manual' }, enabled: true, level: 'aceptar' })
    await c.call('assistant:send', 'uno')
    await c.call('routines:run', (await c.call('routines:list')).at(-1).id)
    await vi.waitFor(() => expect(c.events.filter((e) => e.type === 'routine')).toHaveLength(2))
    expect(c.events.filter((e) => e.type === 'thread')).toEqual([])
    expect((await c.call('threads:list', '')).map((x: any) => x.title)).toEqual(['uno'])
    await c.call('data:clear')
  })
})

it('T3 Code: cuenta cómo van los hilos y escribe en el que se ha confirmado', async () => {
  const list = [{ id: 'a:1', title: 'Pruebas lentas', status: 'running', waiting: false }, { id: 'b', title: 'Pruebas', status: 'completed', waiting: true }, { id: 'c', title: 'Pruebas nuevas', status: 'failed', waiting: false }]
  const act = vi.fn((fn: string, _a: Record<string, string>) => (fn === 't3_list' ? JSON.stringify(list) : fn === 't3_show' ? JSON.stringify([{ role: 'user', content: 've' }, { role: 'assistant', content: 'Voy.' }, { role: 'user', content: 'ya' }]) : 'Mensaje enviado a T3 Code.'))
  await tell({ agents: [] })
  let c = await client(act, 'no')
  expect((await c.call('assistant:send', 'hilos de T3 Code')).error).toBe(true)
  await tell({ agents: ['t3'] })
  expect((await c.call('assistant:send', 'hilos de T3 Code')).text).toBe('Hay 3 hilos de T3 Code.\nPruebas lentas: trabajando\nPruebas: espera tu respuesta\nPruebas nuevas: ha fallado')
  expect((await c.call('assistant:send', 'cómo va el hilo lentas de T3 Code')).text).toBe('Pruebas lentas: trabajando.\nVoy.')
  expect((await c.call('assistant:send', 'dile al hilo prueba de T3 que siga')).text).toContain('Dime cuál')
  expect((await c.call('assistant:send', 'dile al hilo pruebas de T3 que siga')).text).toContain('Cancelado')
  expect(act.mock.calls.some(([fn]) => fn === 't3_send')).toBe(false)
  c = await client(act)
  expect((await c.call('assistant:send', 'dile al hilo pruebas de T3 que siga')).text).toBe('Mensaje enviado a T3 Code.')
  expect(act).toHaveBeenLastCalledWith('t3_send', { thread: 'b', message: 'siga' })
  await tell({})
  await c.call('data:clear')
})

describe('línea de órdenes', () => {
  const post = async (channel: string, args: unknown[] = [], key = token) => {
    const res = await fetch(`http://127.0.0.1:${core.port}/call`, { method: 'POST', headers: { authorization: `Bearer ${key}` }, body: JSON.stringify({ id: 1, channel, args }) })
    return res.ok ? res.json() as Promise<{ ok: boolean; value: any; error: string }> : res.status
  }
  const put = async (path: string, value: string | null) => {
    const r = await post('options:set', [path, value]) as { ok: boolean; value: any; error: string }
    return r.ok ? r.value.value : r.error
  }

  it('cambia los ajustes sin desconectar la ventana abierta, y solo con la clave', async () => {
    const c = await client()
    expect(await post('options:list', [], 'otra')).toBe(401)
    expect(await put('userName', 'Ana María')).toBe('Ana María')
    expect(await put('voice.rate', '1,2')).toBe('1.2')
    expect(await put('voice.micEnabled', 'No')).toBe('false')
    expect(await put('camera.fps', '60')).toBe('60')
    expect(await put('ai.model', 'otro')).toBe('otro')
    const now = await c.call('settings:get')
    expect([now.userName, now.voice.rate, now.voice.micEnabled, now.ai.model]).toEqual(['Ana María', 1.2, false, { ollama: 'otro' }])
    expect([await put('voice.rate', null), await put('ai.model', null)]).toEqual(['1', ''])
    await c.call('settings:reset')
  })

  it('no acepta en silencio lo que no vale', async () => {
    for (const [path, value] of [['voice.rate', '9'], ['voice.rate', ''], ['voice.micEnabled', 'quizá'], ['camera.fps', '31'], ['supervision.level', 'todo'], ['ui.accent', 'rojo'], ['mode', 'x']]) {
      expect(await put(path, value)).toBe(`«${value}» no es un valor válido para ${path}.`)
    }
    expect(await put('__proto__', 'x')).toBe('No existe la opción «__proto__».')
    expect(await put('voice.micId', 'x')).toContain('ventana de JARVIS')
  })

  it('cada opción acepta el valor que enseña', async () => {
    const { value } = await post('options:list') as { value: { path: string; value: string; choices: string[][] }[] }
    for (const o of value.filter((o) => !['voice.micId', 'camera.deviceId'].includes(o.path))) expect(await put(o.path, o.value), o.path).toBe(o.value)
  })
})

it('completa la tarea pendiente que se dice, no una hecha ni una parecida', async () => {
  const c = await client()
  await c.call('memory:clear')
  const say = async (text: string) => (await c.call('assistant:send', text)).text as string
  for (const text of ['comprar pan', 'comprar pan integral', 'llamar al banco']) await c.call('memory:save', 'tarea', text)
  expect(await say('completa la tarea comprar pan')).toBe('Tarea completada: comprar pan')
  expect(await say('marca la tarea comprar pan como hecha')).toBe('Tarea completada: comprar pan integral')
  expect(await say('completa la tarea llamar a Ana')).toContain('No encuentro')
  expect((await c.call('memory:list', '')).filter((m: { done: boolean }) => !m.done)).toMatchObject([{ text: 'llamar al banco' }])
  await c.call('memory:clear')
})

describe('habilidades, ajustes y plugins al pedirlos', () => {
  it('la IA los maneja, y pregunta con todo a la vista', async () => {
    await tell({ agents: ['claude'] })
    const act = vi.fn((_fn: string, _args: Record<string, string>) => 'Hecho.')
    const asked: string[] = []
    const c = await client(act)
    c.ws.on('message', (raw) => {
      const { event } = JSON.parse(String(raw))
      if (event?.name === 'confirm') asked.push(event.arg)
    })
    const say = async (text: string) => (await c.call('assistant:send', text)).text as string
    await c.call('skills:save', '', { name: 'breve', description: 'Responde corto', body: 'Una frase.', enabled: true })
    expect((await c.call('tools:list')).some((x: { name: string }) => x.name === 'use_skill')).toBe(true)
    expect(await say('/skills')).toContain('breve: Responde corto')
    expect(await say('/skills off breve')).toContain('pausada')
    expect(await say('/breve hola')).toContain('No conozco')
    expect(asked).toEqual([])
    expect(await say('/skills remove breve')).toContain('He borrado')
    expect(await c.call('skills:list')).toEqual([])

    expect(await say('/options set voice.rate 1.2')).toBe('Ajuste cambiado. Velocidad: 1.2')
    expect(await say('/options velocidad')).toContain('Velocidad: 1.2 (voice.rate)')
    expect(await say('/options reset voice.rate')).toContain('Velocidad: 1')
    const questions = asked.length
    expect(await say('/options set voice.rate 9')).toContain('no es un valor válido')
    for (const path of ['supervision.level aceptar', 'Supervision.Level aceptar', 'ai.baseUrl http://x', 'ai.headroomUrl http://x', 'ai.provider claude', 'voice.engine elevenlabs', 'images.provider openai', 'email.server x', 'ai.keepThreads si', 'camera.voiceControl si']) expect(await say(`/options set ${path}`)).toContain('a mano')
    expect(await say('/options reset ai.provider')).toContain('a mano')
    expect(asked).toHaveLength(questions)

    // A mode that turns the camera on obeys the same choice as the order that does.
    await c.call('settings:patch', { camera: { voiceControl: false } })
    expect(await say('/mode vision')).toContain('desactivado en los ajustes')
    expect((await c.call('settings:get')).mode).toBe('normal')

    expect(await say('/plugins claude')).toBe('Hecho.')
    expect(asked).toHaveLength(questions)
    await say('/plugins claude install x@y')
    expect(asked.at(-1)).toContain('¿Instalo el plugin «x@y» en Claude Code? Es código de otra persona')
    expect(act).toHaveBeenLastCalledWith('agent_extend', { agent: 'claude', kind: 'plugin', action: 'instalar', name: 'x@y' })
    expect(await say('/status')).toContain('Inteligencia: Ollama')
    await tell({})
  })
  it('el modelo confirmado es solo para el motor de entonces', async () => {
    const c = await client()
    c.ws.removeAllListeners('message')
    c.ws.on('message', (raw) => {
      const m = JSON.parse(String(raw))
      if (!m.event) return c.waiting.get(m.id)?.(m)
      if (m.event.name === 'confirm') void c.call('settings:patch', { ai: { provider: 'lmstudio' } }).then(() => c.call('ui:result', m.event.id, true, 'yes'))
    })
    expect((await c.call('assistant:send', '/options set ai.model x')).text).toContain('ha cambiado')
    expect((await c.call('settings:get')).ai.model.lmstudio).not.toBe('x')
    await c.call('settings:patch', { ai: { provider: 'ollama' } })
  })
  it('sin permiso no instala nada', async () => {
    await tell({ agents: ['claude'] })
    const act = vi.fn(() => '')
    const c = await client(act, 'no')
    expect((await c.call('assistant:send', '/plugins claude install x@y')).text).toContain('Cancelado')
    expect(act).not.toHaveBeenCalled()
    await tell({})
  })
})

describe('programas del ordenador', () => {
  it('abre cualquiera por su nombre, y pregunta por el que no está autorizado', async () => {
    await tell({ apps: ['Mi editor'], installed: ['Spotify', 'Calculadora', 'VLC', 'VLC skins'] })
    const act = vi.fn((fn: string, args: Record<string, string>) => {
      if (fn === 'apps_list') return JSON.stringify({ apps: ['Spotify', 'VLC', 'VLC skins', 'VideoVLC'], sources: ['flatpak', 'snap'] })
      return fn.startsWith('open_') ? `He abierto ${args.name}.` : 'Hecho.'
    })
    const asked: string[] = []
    const c = await client(act)
    c.ws.on('message', (raw) => {
      const { event } = JSON.parse(String(raw))
      if (event?.name === 'confirm') asked.push(event.arg)
    })
    const say = async (text: string) => (await c.call('assistant:send', text)).text as string
    expect(await say('abre la calculadora')).toBe('He abierto calculadora.')
    expect(await say('abre mi editor')).toBe('He abierto Mi editor.')
    expect(act).toHaveBeenLastCalledWith('open_app', { name: 'Mi editor' }) // which only opens the authorised ones
    expect(asked).toEqual([])
    expect(await say('abre Spotify')).toBe('He abierto Spotify.')
    expect(act).toHaveBeenLastCalledWith('open_program', { name: 'Spotify' })
    expect(asked).toEqual(['¿Abro «Spotify»? No está en tu lista de programas autorizados.'])
    expect(await say('qué programas tengo instalados')).toBe('Hay 4 programas instalados.\nSpotify\nVLC\nVLC skins\nVideoVLC')
    expect(await say('/apps updates')).toBe('Hecho.')
    expect(asked).toHaveLength(1)
    expect(await say('/apps install')).toContain('Falta')
    await say('/apps install snap vlc')
    expect(asked.at(-1)).toContain('¿Instalo «vlc» (snap)? Aceptas las condiciones')
    expect(act).toHaveBeenLastCalledWith('apps_manage', { action: 'instalar', name: 'vlc', source: 'snap' })
    await tell({})
  })
  it('una aplicación anterior, que no dice qué programas hay, sigue sirviendo', async () => {
    expect(await tell({ installed: undefined, apps: ['Mi editor'] })).toBe(204)
    const c = await client(() => 'Abierto.')
    expect((await c.call('assistant:send', 'abre mi editor')).text).toBe('Abierto.')
    await tell({})
  })
  it('sin permiso no instala, ni abre lo que no existe', async () => {
    await tell({ installed: ['VLC'] })
    const act = vi.fn((_fn: string) => JSON.stringify({ apps: [], sources: [] }))
    const c = await client(act, 'no')
    expect((await c.call('assistant:send', '/apps remove vlc')).text).toContain('Cancelado')
    expect(act).not.toHaveBeenCalled()
    expect((await c.call('assistant:send', 'abre vlc')).text).toContain('No encuentro ningún programa')
    expect(act.mock.calls.map(([fn]) => fn)).toEqual(['apps_list'])
    await tell({})
  })
})

it('sin ninguna ventana, los errores salen en el idioma del terminal', async () => {
  const fail = async (tag: string) => {
    const res = await fetch(`http://127.0.0.1:${core.port}/call`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'accept-language': tag }, body: JSON.stringify({ id: 1, channel: 'options:set', args: ['voice.rate', '9'] }) })
    return (await res.json() as { error: string }).error
  }
  await vi.waitFor(async () => expect(await fail('en-GB')).toBe('“9” is not a valid value for voice.rate.')) // once the last window has gone
  expect(await fail('C')).toContain('not a valid')
  const c = await client() // what the window says is what counts
  await c.call('app:hello', 'Europe/Madrid', 'es-ES')
  expect(await fail('en-GB')).toContain('no es un valor válido')
})

describe('servicios', () => {
  it('busca en Internet', async () => {
    const c = await client()
    expect((await c.call('assistant:send', 'busca en internet faros & más')).text).toBe('Esto es lo que he encontrado sobre «faros & más».\n1. Faro. Un faro\nhttps://a.b')
    expect(seen.at(-1)!.url).toBe('/search?q=faros+%26+m%C3%A1s&format=json&language=es')
  })
  it('crea y guarda una imagen, y la clave solo va a su servidor', async () => {
    const act = vi.fn((_: string, _a: Record<string, string>) => 'C:\\imagen.png')
    const c = await client(act)
    expect((await c.call('assistant:send', 'crea una imagen de un faro')).text).toContain('Conexiones')
    await c.call('settings:patch', { images: { provider: 'xai' }, ai: { baseUrl: { xai: base } } })
    await tell({ secrets: { xai: { host: 'https://api.x.ai', value: 'k' } } })
    expect((await c.call('assistant:send', 'crea una imagen de un faro')).text).toContain('Conexiones')
    await tell({ secrets: { xai: { host: base.replace('http:', 'https:'), value: 'k' } } })
    expect((await c.call('assistant:send', 'crea una imagen de un faro')).text).toContain('Conexiones')
    await tell({ secrets: { xai: { host: base, value: 'k' } } })
    expect((await c.call('assistant:send', 'crea una imagen de un faro')).text).toContain('C:\\imagen.png')
    expect(seen.at(-1)).toMatchObject({ url: '/images/generations', key: 'Bearer k' })
    expect(JSON.parse(seen.at(-1)!.body)).toMatchObject({ prompt: 'un faro', response_format: 'b64_json' })
    expect(act).toHaveBeenLastCalledWith('save_image', { data: 'aW1n' })
  })
})
