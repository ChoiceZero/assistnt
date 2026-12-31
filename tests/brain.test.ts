import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Assistant } from '../core/ai/assistant'
import { shrink } from '../core/ai/headroom'
import { chat, listModels, offered, pullModel, type Brain, type ChatRequest, type Msg } from '../core/ai/providers'
import { Store } from '../core/memory/store'
import { Toolbox, type Tool } from '../core/tools/toolbox'
import { defaults } from '../shared/settings'
import type { MainEvent } from '../shared/types'

const servers: Server[] = []
afterEach(() => servers.splice(0).forEach((s) => (s.closeAllConnections(), s.close())))

type Seen = { url: string; headers: IncomingMessage['headers']; body: any }
/** A local server that answers each request with the next reply and records what it was sent. */
async function serve(...replies: unknown[]): Promise<{ url: string; seen: Seen[] }> {
  const seen: Seen[] = []
  const server = createServer(async (req, res) => {
    let raw = ''
    for await (const c of req) raw += c
    seen.push({ url: req.url!, headers: req.headers, body: raw && JSON.parse(raw) })
    const r = replies.length > 1 ? replies.shift() : replies[0]
    if (r === 'hang') return
    const { status = 200, text } = (r ?? {}) as { status?: number; text?: string }
    res.writeHead(status, { 'content-type': 'application/json' }).end(text ?? JSON.stringify(r))
  })
  servers.push(server)
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, seen }
}

const schema = { type: 'object' as const, properties: { name: { type: 'string' } }, required: ['name'], additionalProperties: false as const }
const request = (messages: Msg[] = [{ role: 'user', content: 'hola' }]): ChatRequest => ({ system: 'S', messages, tools: [{ name: 'open_app', description: 'D', schema }], temperature: 0.3, contextTokens: 4096 })
const loop: Msg[] = [
  { role: 'user', content: 'abre' },
  { role: 'assistant', content: '', calls: [{ id: 'c1', name: 'open_app', args: { name: 'x' } }, { id: 'c2', name: 'open_app', args: { name: 'y' } }] },
  { role: 'tool', id: 'c1', name: 'open_app', content: 'bien', failed: false },
  { role: 'tool', id: 'c2', name: 'open_app', content: 'mal', failed: true },
]

describe('proveedores', () => {
  it('Ollama: herramientas, opciones y pensamientos ocultos', async () => {
    const s = await serve({ message: { content: '<think>mmm</think>Hola', tool_calls: [{ function: { name: 'open_app', arguments: { name: 'x' } } }] } })
    const r = await chat({ kind: 'ollama', baseUrl: s.url, model: 'q', local: true }, request(loop))
    expect(r).toMatchObject({ content: 'Hola', calls: [{ name: 'open_app', args: { name: 'x' } }] })
    expect(s.seen[0].body).toMatchObject({ stream: false, options: { temperature: 0.3, num_ctx: 4096 }, messages: [{ role: 'system' }, {}, { tool_calls: [{ function: { arguments: { name: 'x' } } }, {}] }, { role: 'tool', tool_name: 'open_app' }, {}] })
  })
  it('Ollama: un modelo que no admite herramientas contesta sin ellas', async () => {
    const s = await serve({ status: 400, text: '{"error":"x does not support tools"}' }, { message: { content: 'Hola' } })
    expect((await chat({ kind: 'ollama', baseUrl: s.url, model: 'x', local: true }, request())).content).toBe('Hola')
    expect(s.seen.map((r) => 'tools' in r.body)).toEqual([true, false])
  })
  it('Ollama: dice cuáles solo conversan y calla los que no conversan', async () => {
    const s = await serve({ models: [{ name: 'b', size: 5, capabilities: ['completion'] }, { name: 'a', size: 3, capabilities: ['completion', 'tools'] }, { name: 'c', capabilities: ['embedding'] }, { name: 'nomic-embed-text' }, { name: 'viejo' }] })
    expect(await offered({ kind: 'ollama', baseUrl: s.url, model: '', local: true })).toEqual([
      { name: 'a', bytes: 3, onlyTalks: false }, { name: 'b', bytes: 5, onlyTalks: true }, { name: 'viejo', bytes: 0, onlyTalks: false }])
  })
  it('compatibles con OpenAI: clave, identificadores y JSON roto', async () => {
    const s = await serve({ choices: [{ message: { content: null, tool_calls: [{ id: 'a', function: { name: 'open_app', arguments: '{"name":' } }] } }] })
    const r = await chat({ kind: 'openai', baseUrl: `${s.url}/v1`, model: 'm', key: 'k', local: false }, request(loop))
    expect(r.calls).toEqual([{ id: 'a', name: 'open_app', args: null }])
    expect(s.seen[0]).toMatchObject({ url: '/v1/chat/completions', headers: { authorization: 'Bearer k' }, body: { messages: [{}, {}, { tool_calls: [{ id: 'c1' }, { id: 'c2' }] }, { tool_call_id: 'c1' }, { tool_call_id: 'c2' }] } })
    expect(s.seen[0].body).not.toHaveProperty('temperature')
  })
  it('Claude: conserva sus bloques y agrupa los resultados', async () => {
    const content = [{ type: 'thinking', thinking: '', signature: 's' }, { type: 'tool_use', id: 't', name: 'open_app', input: { name: 'z' } }]
    const s = await serve({ id: 'm', type: 'message', role: 'assistant', model: 'claude-opus-5-6', content, stop_reason: 'tool_use', usage: {} })
    const messages = structuredClone(loop)
    ;(messages[1] as { raw?: unknown }).raw = content
    const r = await chat({ kind: 'anthropic', baseUrl: s.url, model: 'claude-opus-5-6', key: 'k', local: false }, request(messages))
    expect(r.calls).toEqual([{ id: 't', name: 'open_app', args: { name: 'z' } }])
    const { body, headers } = s.seen[0]
    expect(headers.authorization).toBe('Bearer k')
    expect(body.messages[1].content).toEqual(content)
    expect(body.messages[2].content).toMatchObject([{ tool_use_id: 'c1', is_error: false }, { tool_use_id: 'c2', is_error: true }])
    expect(body).toMatchObject({ output_config: { effort: 'low' }, fallbacks: 'default' })
    expect(body).not.toHaveProperty('temperature')
  })
  it('Claude: una negativa no ejecuta nada', async () => {
    const s = await serve({ id: 'm', type: 'message', role: 'assistant', model: 'x', content: [{ type: 'tool_use', id: 't', name: 'open_app', input: {} }], stop_reason: 'refusal', usage: {} })
    expect((await chat({ kind: 'anthropic', baseUrl: s.url, model: 'claude-opus-5-6', key: 'k', local: false }, request())).calls).toEqual([])
  })
  it('explica los errores', async () => {
    const s = await serve({ status: 401, text: '{}' })
    await expect(listModels({ kind: 'openai', baseUrl: s.url, model: '', local: true })).rejects.toThrow('clave')
    await expect(listModels({ kind: 'ollama', baseUrl: 'http://127.0.0.1:9', model: '', local: true })).rejects.toThrow('No hay conexión')
  })
  it('no envía la clave sin cifrar por Internet', async () => {
    const ask = (baseUrl: string, kind: 'openai' | 'anthropic' = 'openai') => chat({ kind, baseUrl, model: 'm', key: 'k', local: false }, request())
    const net = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('sin red'))
    for (const kind of ['openai', 'anthropic'] as const) await expect(ask('http://ejemplo.com/v1', kind)).rejects.toThrow('sin cifrar a ejemplo.com')
    expect(net).not.toHaveBeenCalled()
    for (const url of ['https://ejemplo.com/v1', 'http://192.168.1.5:8000/v1', 'http://nas:8000/v1', 'http://localhost:1234/v1']) await expect(ask(url)).rejects.toThrow('No hay conexión')
    net.mockRestore()
  })
  it('lista modelos y sigue una descarga', async () => {
    const s = await serve({ models: [{ name: 'b' }, { name: 'a' }] }, { text: '{"status":"bajando","total":10,"completed":5}\n{"status":"success"}' }, { text: '{"error":"no existe"}\n' })
    expect(await listModels({ kind: 'ollama', baseUrl: s.url, model: '', local: true })).toEqual(['a', 'b'])
    const steps: [string, number][] = []
    await pullModel(s.url, 'a', (t, p) => steps.push([t, p]))
    expect(steps).toEqual([['bajando', 50], ['success', 0]])
    await expect(pullModel(s.url, 'zz', () => {})).rejects.toThrow('no existe')
  })
})

describe('compresión', () => {
  const long: Msg[] = [{ role: 'user', content: 'q' }, { role: 'assistant', content: '', calls: [{ id: 'c', name: 't', args: {} }] }, { role: 'tool', id: 'c', name: 't', content: 'x'.repeat(20_000), failed: false }]
  it('sin Headroom recorta por el medio', async () => {
    const out = await shrink(long, 'm', '', () => {})
    expect(out[2].content.length).toBeLessThan(6100)
    expect(long[2].content.length).toBe(20_000)
  })
  it('al recortar conserva los errores del medio', async () => {
    const content = `${'x'.repeat(9000)}\nFATAL disco lleno\n${'y'.repeat(9000)}`
    const out = (await shrink([{ ...long[2], content } as Msg], 'm', '', () => {}))[0].content
    expect(out).toContain('FATAL disco lleno')
    expect(out.length).toBeLessThan(7000)
  })
  it('no recorta por el medio lo que Headroom ha conservado', async () => {
    const kept = `${'a'.repeat(4000)} ERROR disco lleno ${'b'.repeat(4000)}`
    const s = await serve({ messages: [{ role: 'user', content: 'q' }, { role: 'assistant', content: null }, { role: 'tool', tool_call_id: 'c', content: kept }], tokens_before: 9, tokens_after: 3, tokens_saved: 6, compression_ratio: 0.3, transforms_applied: [], ccr_hashes: [] })
    const notes: string[] = []
    expect((await shrink(long, 'm', s.url, (n) => notes.push(n)))[2].content).toBe(kept)
    expect(notes).toEqual(['Headroom: 9 -> 3 tokens'])
  })
  it('si Headroom no responde, sigue adelante y lo anota', async () => {
    const notes: string[] = []
    expect((await shrink(long, 'm', 'http://127.0.0.1:9', (n) => notes.push(n)))[2].content).toContain('recortado')
    expect(notes[0]).toContain('no disponible')
  })
})

describe('asistente', () => {
  const setup = (url: string, confirm = true, settings = defaults, brain: Brain = { kind: 'ollama', baseUrl: url, model: 'm', local: true }) => {
    const ran: string[] = []
    const events: MainEvent[] = []
    const store = new Store(':memory:')
    const tool = (name: string, extra: Partial<Tool> = {}): Tool => ({ name, description: name, group: 'escritorio', params: { name: { description: '' } }, say: () => name, run: (a) => (ran.push(`${name}:${a.name}`), `hecho ${a.name}`), ...extra })
    const tools = new Toolbox([tool('open_app'), tool('borrar', { confirm: () => '¿Seguro?' }), tool('falla', { run: () => { throw new Error('acceso denegado') } }), tool('largo', { run: () => 'x'.repeat(9000) })])
    const assistant = new Assistant({ store, tools, settings: () => settings, apps: () => [], brain: () => brain, emit: (e) => events.push(e), confirm: async () => confirm, log: () => {} })
    return { assistant, ran, store, events }
  }
  const use = (name: string, args: unknown = { name: 'x' }) => ({ message: { content: '', tool_calls: [{ function: { name, arguments: args } }] } })
  const say = (content: string) => ({ message: { content } })

  it('una orden directa funciona sin IA', async () => {
    const t = setup('http://127.0.0.1:9')
    expect((await t.assistant.handle('abre la calculadora')).text).toBe('hecho calculadora')
    expect(t.store.actions()[0]).toMatchObject({ tool: 'open_app', ok: true })
  })
  it('sin conexión lo explica en vez de bloquearse', async () => {
    expect(await setup('http://127.0.0.1:9').assistant.handle('cuéntame algo')).toMatchObject({ error: true, text: expect.stringContaining('No hay conexión') })
  })
  it('encadena herramientas y devuelve el resultado real al modelo', async () => {
    const s = await serve(use('open_app'), use('falla'), say('Uno abierto; el otro ha fallado.'))
    const t = setup(s.url)
    expect((await t.assistant.handle('haz dos cosas')).text).toContain('ha fallado')
    expect(s.seen[2].body.messages.at(-1).content).toBe('ERROR: acceso denegado')
    expect(t.ran).toEqual(['open_app:x'])
  })
  it('no ejecuta herramientas inventadas ni argumentos inválidos', async () => {
    const s = await serve(use('powershell', { command: 'rm' }), use('open_app', { name: 'x', '-Command': 'y' }), say('No puedo.'))
    const t = setup(s.url)
    await t.assistant.handle('borra todo')
    expect(t.ran).toEqual([])
    expect(t.store.actions().every((a) => !a.ok)).toBe(true)
  })
  it('respeta un no', async () => {
    const s = await serve(use('borrar'), say('De acuerdo.'))
    const t = setup(s.url, false)
    await t.assistant.handle('borra x')
    expect(t.ran).toEqual([])
    expect(s.seen[1].body.messages.at(-1).content).toContain('Cancelado')
  })
  it('corta un bucle de herramientas', async () => {
    const s = await serve(use('open_app'))
    const t = setup(s.url)
    await t.assistant.handle('repite')
    expect(t.ran).toHaveLength(6)
    expect(s.seen.at(-1)!.body).not.toHaveProperty('tools')
  })
  it('Claude recibe siempre las mismas herramientas y lo anterior sin tocar, o rechazaría lo que ha pensado', async () => {
    const model = await serve({ id: 'm', type: 'message', role: 'assistant', model: 'claude-opus-5-6', content: [{ type: 'thinking', thinking: '', signature: 's' }, { type: 'tool_use', id: 't', name: 'largo', input: { name: 'x' } }], stop_reason: 'tool_use', usage: {} })
    // It works once and then goes down, so the long results are shortened in two ways.
    const headroom = await serve({ messages: [{}, {}, { role: 'tool', content: 'resumen' }], tokens_before: 9, tokens_after: 3, tokens_saved: 6, compression_ratio: 0.3, transforms_applied: [], ccr_hashes: [] }, { status: 500, text: '{}' })
    const t = setup('', true, { ...defaults, ai: { ...defaults.ai, provider: 'anthropic', headroomUrl: headroom.url } }, { kind: 'anthropic', baseUrl: model.url, model: 'claude-opus-5-6', key: 'k', local: false })
    await t.assistant.handle('repite')
    const bodies = model.seen.map((x) => x.body)
    expect(bodies).toHaveLength(7)
    expect(bodies.map((b) => b.tool_choice)).toEqual([...Array(6).fill(undefined), { type: 'none' }])
    bodies.slice(1).forEach((b, i) => {
      expect(b.tools).toEqual(bodies[i].tools)
      expect(b.messages.slice(0, bodies[i].messages.length)).toEqual(bodies[i].messages)
    })
    expect(bodies[6].messages[2].content[0].content).toBe('resumen')
  })
  it('no ofrece herramientas a un agente, que ya tiene las suyas', async () => {
    const s = await serve(say('Hola.'))
    const t = setup(s.url, true, { ...defaults, ai: { ...defaults.ai, provider: 'hermes' } })
    await t.assistant.handle('cuéntame algo')
    expect(s.seen[0].body).not.toHaveProperty('tools')
  })
  it('la supervisión decide: todo, según la función o nada', async () => {
    const s = await serve(use('borrar'), say('Hecho.'))
    const run = async (supervision: Partial<typeof defaults.supervision>, order: string, url = 'http://127.0.0.1:9') => {
      const t = setup(url, false, { ...defaults, supervision: { ...defaults.supervision, ...supervision } })
      await t.assistant.handle(order)
      return t.ran.length
    }
    expect(await run({}, 'abre la calculadora')).toBe(1)
    expect(await run({ ask: { open_app: 'siempre' } }, 'abre la calculadora')).toBe(0)
    expect(await run({ level: 'preguntar' }, 'abre la calculadora')).toBe(0)
    expect(await run({ level: 'aceptar', ask: { open_app: 'siempre' } }, 'abre la calculadora')).toBe(1)
    expect(await run({ level: 'aceptar' }, 'borra x', s.url)).toBe(1)
    const never = await serve(use('borrar'), say('Hecho.'))
    expect(await run({ ask: { borrar: 'nunca' } }, 'borra x', never.url)).toBe(1)
  })
  it('un mensaje nuevo interrumpe al anterior', async () => {
    const s = await serve('hang', say('Segunda.'))
    const t = setup(s.url)
    const first = t.assistant.handle('una pregunta larga')
    while (!s.seen.length) await new Promise((r) => setTimeout(r, 5))
    expect((await t.assistant.handle('otra')).text).toBe('Segunda.')
    expect((await first).text).toBe('')
  })
  it('pregunta lo que falta y usa la respuesta', async () => {
    const t = setup('http://127.0.0.1:9')
    expect(await t.assistant.handle('busca un archivo')).toMatchObject({ expectReply: true })
    await t.assistant.handle('trabajo')
    expect(t.store.actions()[0]).toMatchObject({ tool: 'search_files', args: '{"query":"trabajo"}' })
    await t.assistant.handle('crea una carpeta')
    expect((await t.assistant.handle('déjalo')).text).toContain('lo dejo')
  })
  it('lleva al modelo los recuerdos relevantes', async () => {
    const s = await serve(say('El martes.'))
    const t = setup(s.url)
    t.store.save('personal', 'El dentista es el martes')
    t.store.save('personal', 'Mi coche es rojo')
    await t.assistant.handle('¿cuándo tengo dentista?')
    const sent = s.seen[0].body.messages.at(-1).content
    expect(sent).toContain('martes')
    expect(sent).not.toContain('rojo')
  })
})
