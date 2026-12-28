import { compress } from 'headroom-ai'
import { reach } from '../net'
import type { Msg } from './providers'

const LIMIT = 6000
/** Instructions, not data: half of them would say something else. */
const WHOLE = new Set(['use_skill'])
const ALERT = /.{0,120}(?:error|fatal|exception|traceback|failed|fall[oóa]|denegad).{0,200}/gi

/** Drops the middle, except the first lines in it that look like a problem. */
function cut(text: string, limit: number): string {
  const middle = text.slice(limit / 2, -limit / 2)
  const alerts = Array.from(middle.matchAll(ALERT), (m) => m[0].trim()).slice(0, 10)
  return [text.slice(0, limit / 2), '[... recortado ...]', ...(alerts.length ? [...alerts, '[... recortado ...]'] : []), text.slice(-limit / 2)].join('\n')
}

/**
 * Shrinks large tool results before the model reads them. With a Headroom proxy configured it does the work and
 * keeps errors and outliers; without one, or if it is down, long results lose their middle.
 */
export async function shrink(messages: Msg[], model: string, proxy: string, log: (m: string) => void): Promise<Msg[]> {
  const big = (m: Msg) => m.role === 'tool' && !WHOLE.has(m.name) && m.content.length > 1500
  if (!messages.some(big)) return messages
  let out = messages
  // Headroom's result keeps the unusual rows wherever they are, so cutting its middle could drop them.
  let limit = LIMIT
  if (proxy) {
    try {
      const wire = messages.map((m) =>
        m.role === 'tool' ? { role: 'tool', tool_call_id: m.id, content: m.content }
        : m.role === 'assistant' && m.calls?.length
          ? { role: 'assistant', content: m.content || null, tool_calls: m.calls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.args) } })) }
          : { role: m.role, content: m.content })
      const r = await compress(wire, { model, baseUrl: reach(proxy), timeout: 5000, retries: 0, fallback: false, format: 'openai' })
      if (r.messages.length === messages.length) {
        out = messages.map((m, i) => (big(m) && typeof r.messages[i].content === 'string' ? { ...m, content: r.messages[i].content } : m))
        limit = LIMIT * 2
        log(`Headroom: ${r.tokensBefore} -> ${r.tokensAfter} tokens`)
      }
    } catch (e) {
      log(`Headroom no disponible: ${(e as Error).message}`)
    }
  }
  return out.map((m) => (m.role === 'tool' && !WHOLE.has(m.name) && m.content.length > limit
    ? { ...m, content: cut(m.content, limit) }
    : m))
}
