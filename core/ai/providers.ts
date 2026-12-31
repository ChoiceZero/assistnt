import Anthropic from '@anthropic-ai/sdk'
import { t } from '../../shared/i18n'
import { isLocal } from '../../shared/providers'
import { reach } from '../net'

export interface ToolSpec { name: string; description: string; schema: { type: 'object'; properties: Record<string, unknown>; required: string[]; additionalProperties: false } }
export interface ToolCall { id: string; name: string; args: unknown }
export type Msg =
  | { role: 'user'; content: string }
  /** `raw` keeps Claude's own blocks: its thinking must be sent back untouched inside a tool loop. */
  | { role: 'assistant'; content: string; calls?: ToolCall[]; raw?: Anthropic.Beta.BetaContentBlock[] }
  | { role: 'tool'; id: string; name: string; content: string; failed: boolean }

export interface Brain { kind: 'ollama' | 'openai' | 'anthropic' | 'cli'; baseUrl: string; model: string; key?: string; local: boolean; /** Asks a terminal agent on the computer. */ ask?: (prompt: string, signal?: AbortSignal) => Promise<string> }
export interface ChatRequest { system: string; messages: Msg[]; tools: ToolSpec[]; /** No more calls: only the answer. */ last?: boolean; temperature: number; contextTokens: number; signal?: AbortSignal }
export interface ChatResult { content: string; calls: ToolCall[]; raw?: Anthropic.Beta.BetaContentBlock[] }

export class ProviderError extends Error {}

/** Machines of the same home or office, where plain HTTP is the norm. */
const NEAR = /^(10|192\.168|172\.(1[6-9]|2\d|3[01]))\.[\d.]+$|^[^.:]+$|^\[f[cde]|\.(local|lan|home|internal)$/
/** A key never crosses the Internet unencrypted. */
function sealed(url: string, key?: string): string | undefined {
  const { protocol, hostname, host } = new URL(url)
  if (key && protocol === 'http:' && !isLocal(url) && !NEAR.test(hostname)) throw new ProviderError(t`No envío la clave sin cifrar a ${host}. Usa una dirección que empiece por https.`)
  return key
}

export async function http(url: string, init: RequestInit, key?: string): Promise<Response> {
  sealed(url, key)
  let res: Response
  try {
    res = await fetch(reach(url), { ...init, headers: { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) } })
  } catch (e) {
    if ((e as Error).name === 'AbortError' || (e as Error).name === 'TimeoutError') throw e
    throw new ProviderError(t`No hay conexión con ${new URL(url).host}.`)
  }
  if (res.ok) return res
  const body = await res.text()
  let detail = body
  try {
    const json = JSON.parse(body)
    detail = json.error?.message ?? json.error ?? body
  } catch { /* plain text error */ }
  if (res.status === 401 || res.status === 403) throw new ProviderError(t`La clave no es válida o no tiene permiso (${res.status}).`)
  if (res.status === 429) throw new ProviderError(t`El proveedor ha limitado las peticiones. Espera un momento.`)
  throw new ProviderError(t`Error ${res.status}: ${String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 300)}`)
}

const post = (url: string, body: unknown, key?: string, signal?: AbortSignal) =>
  http(url, { method: 'POST', body: JSON.stringify(body), signal }, key)

/** Local reasoning models print their thoughts inline. */
const withoutThoughts = (text: string) => text.replace(/<think>[\s\S]*?(<\/think>|$)/g, '').trim()

const asFunctions = (tools: ToolSpec[]) =>
  tools.length ? { tools: tools.map((tool) => ({ type: 'function', function: { name: tool.name, description: tool.description, parameters: tool.schema } })) } : {}

async function ollama(b: Brain, r: ChatRequest): Promise<ChatResult> {
  const messages = r.messages.map((m) => {
    if (m.role === 'tool') return { role: 'tool', tool_name: m.name, content: m.content }
    if (m.role === 'assistant') return { role: 'assistant', content: m.content, ...(m.calls?.length ? { tool_calls: m.calls.map((c) => ({ function: { name: c.name, arguments: c.args } })) } : {}) }
    return m
  })
  const ask = (tools: ToolSpec[]) => post(`${b.baseUrl}/api/chat`, {
    model: b.model,
    stream: false,
    keep_alive: '10m',
    messages: [{ role: 'system', content: r.system }, ...messages],
    options: { temperature: r.temperature, num_ctx: r.contextTokens },
    ...asFunctions(tools),
  }, b.key, r.signal)
  const res = await ask(r.tools).catch((e: Error) => {
    // Some models can only talk. Better that than nothing: the direct orders do not need them.
    if (e instanceof ProviderError && e.message.includes('does not support tools')) return ask([])
    throw e
  })
  const { message } = (await res.json()) as { message: { content?: string; tool_calls?: { function: { name: string; arguments: unknown } }[] } }
  return {
    content: withoutThoughts(message.content ?? ''),
    calls: (message.tool_calls ?? []).map((c, i) => ({ id: `call_${i}`, name: c.function.name, args: c.function.arguments })),
  }
}

async function openai(b: Brain, r: ChatRequest): Promise<ChatResult> {
  const messages = r.messages.map((m) => {
    if (m.role === 'tool') return { role: 'tool', tool_call_id: m.id, content: m.content }
    if (m.role === 'assistant') return { role: 'assistant', content: m.content, ...(m.calls?.length ? { tool_calls: m.calls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.args) } })) } : {}) }
    return m
  })
  const res = await post(`${b.baseUrl}/chat/completions`, {
    model: b.model,
    messages: [{ role: 'system', content: r.system }, ...messages],
    // Hosted reasoning models reject a temperature, so only local servers get one.
    ...(b.local ? { temperature: r.temperature } : {}),
    ...asFunctions(r.tools),
  }, b.key, r.signal)
  const json = (await res.json()) as { choices?: { message: { content?: string | null; tool_calls?: { id: string; function: { name: string; arguments: string } }[] } }[] }
  const message = json.choices?.[0]?.message
  if (!message) throw new ProviderError(t`El proveedor ha devuelto una respuesta vacía.`)
  return {
    content: withoutThoughts(message.content ?? ''),
    calls: (message.tool_calls ?? []).map((c) => {
      let args: unknown
      try {
        args = JSON.parse(c.function.arguments || '{}')
      } catch {
        args = null // rejected by validation, which tells the model
      }
      return { id: c.id, name: c.function.name, args }
    }),
  }
}

const claude = (b: Brain) => new Anthropic({ baseURL: reach(b.baseUrl), ...(sealed(b.baseUrl, b.key) ? { apiKey: b.key } : {}) })

async function anthropic(b: Brain, r: ChatRequest): Promise<ChatResult> {
  const messages: Anthropic.Beta.BetaMessageParam[] = []
  for (const m of r.messages) {
    if (m.role === 'user') messages.push({ role: 'user', content: m.content })
    else if (m.role === 'assistant') messages.push({ role: 'assistant', content: m.raw ?? m.content })
    else {
      const block: Anthropic.Beta.BetaToolResultBlockParam = { type: 'tool_result', tool_use_id: m.id, content: m.content, is_error: m.failed }
      const last = messages.at(-1)
      // All results of one turn travel in a single user message.
      if (last?.role === 'user' && Array.isArray(last.content)) last.content.push(block)
      else messages.push({ role: 'user', content: [block] })
    }
  }
  const effort = /^claude-(fable|opus|sonnet|haiku)-5/.test(b.model)
  const fallback = /^claude-(fable-5|opus-5|sonnet-5-[56])/.test(b.model)
  let res: Anthropic.Beta.BetaMessage
  try {
    res = await claude(b).beta.messages.create({
      model: b.model,
      max_tokens: 16000,
      system: r.system,
      messages,
      ...(r.tools.length ? { tools: r.tools.map((tool) => ({ name: tool.name, description: tool.description, input_schema: tool.schema })) } : {}),
      // The tools stay: Claude's thinking is signed with them, and without them the whole request is rejected.
      ...(r.tools.length && r.last ? { tool_choice: { type: 'none' as const } } : {}),
      ...(effort ? { output_config: { effort: 'low' as const } } : {}),
      ...(fallback ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
    }, { signal: r.signal })
  } catch (e) {
    if (e instanceof Anthropic.APIUserAbortError) throw new DOMException('Cancelado', 'AbortError')
    if (e instanceof Anthropic.AuthenticationError) throw new ProviderError(t`La clave de Anthropic no es válida.`)
    if (e instanceof Anthropic.NotFoundError) throw new ProviderError(t`El modelo ${b.model} no existe.`)
    if (e instanceof Anthropic.RateLimitError) throw new ProviderError(t`Anthropic ha limitado las peticiones. Espera un momento.`)
    if (e instanceof Anthropic.APIConnectionError) throw new ProviderError(t`No hay conexión con Anthropic.`)
    if (e instanceof Anthropic.APIError) throw new ProviderError(t`Error de Anthropic: ${e.message.slice(0, 300)}`)
    throw e
  }
  if (res.stop_reason === 'refusal') return { content: t`No puedo ayudar con esa petición.`, calls: [] }
  return {
    content: res.content.flatMap((c) => (c.type === 'text' ? [c.text] : [])).join('\n').trim(),
    calls: res.stop_reason === 'tool_use' ? res.content.flatMap((c) => (c.type === 'tool_use' ? [{ id: c.id, name: c.name, args: c.input }] : [])) : [],
    raw: res.content,
  }
}

/** Terminal agents take one text and give one back. They have their own tools, so ours are not offered. */
async function cli(b: Brain, r: ChatRequest): Promise<ChatResult> {
  const said = r.messages.map((m) => `${m.role === 'user' ? 'Usuario' : 'JARVIS'}: ${m.content}`).join('\n\n')
  r.signal?.throwIfAborted()
  const work = b.ask!(`${r.system}\n\nNo hagas ningún plan ni cambies nada: contesta solo con lo que diría JARVIS a continuación.\n\n${said}`, r.signal)
  const content = await work.catch((e: Error) => {
    r.signal?.throwIfAborted()
    throw new ProviderError(e.message)
  })
  return { content, calls: [] }
}

export const chat = (b: Brain, r: ChatRequest): Promise<ChatResult> => ({ ollama, openai, anthropic, cli })[b.kind](b, r.last && b.kind !== 'anthropic' ? { ...r, tools: [] } : r)

interface Offered { name: string; bytes: number; onlyTalks: boolean }
export const listModels = async (b: Brain, wait?: number): Promise<string[]> => (await offered(b, wait)).map((m) => m.name)
const simple = (name: string): Offered => ({ name, bytes: 0, onlyTalks: false })

export async function offered(b: Brain, wait = 5000): Promise<Offered[]> {
  const signal = AbortSignal.timeout(wait)
  if (b.kind === 'anthropic') {
    try {
      return (await claude(b).models.list({ limit: 100 }, { signal, maxRetries: 0 })).data.map((m) => simple(m.id))
    } catch (e) {
      throw new ProviderError(e instanceof Anthropic.AuthenticationError ? t`La clave de Anthropic no es válida.` : t`No hay conexión con Anthropic o falta la clave.`)
    }
  }
  const res = await http(b.kind === 'ollama' ? `${b.baseUrl}/api/tags` : `${b.baseUrl}/models`, { signal }, b.key)
  const json = (await res.json()) as { models?: { name: string; size?: number; capabilities?: string[] }[]; data?: { id: string }[] }
  // Only recent versions of Ollama say what each model can do.
  const list = json.models?.filter((m) => m.capabilities?.includes('completion') ?? true).map((m) => ({ name: m.name, bytes: m.size ?? 0, onlyTalks: m.capabilities ? !m.capabilities.includes('tools') : false })) ?? json.data?.map((m) => simple(m.id)) ?? []
  return list.filter((m) => !/embed/i.test(m.name)).sort((x, y) => (x.name < y.name ? -1 : 1))
}

export const removeModel = async (baseUrl: string, model: string): Promise<void> =>
  void (await http(`${baseUrl}/api/delete`, { method: 'DELETE', body: JSON.stringify({ model }) }))

/** Downloads an Ollama model, reporting progress line by line. */
export async function pullModel(baseUrl: string, model: string, progress: (status: string, percent: number) => void): Promise<void> {
  const res = await post(`${baseUrl}/api/pull`, { model })
  let buffer = ''
  const line = (text: string) => {
    if (!text.trim()) return
    const p = JSON.parse(text) as { status?: string; error?: string; total?: number; completed?: number }
    if (p.error) throw new ProviderError(p.error)
    progress(p.status ?? '', p.total ? Math.round(((p.completed ?? 0) / p.total) * 100) : 0)
  }
  for await (const chunk of res.body!.pipeThrough(new TextDecoderStream())) {
    buffer += chunk
    const lines = buffer.split('\n')
    buffer = lines.pop()!
    lines.forEach(line)
  }
  line(buffer)
}
