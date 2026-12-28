import { t, tr } from '../../shared/i18n'
import type { Mode, ToolInfo } from '../../shared/types'
import type { ToolSpec } from '../ai/providers'

export interface Param { description: string; enum?: string[]; max?: number; optional?: boolean }
export interface Tool {
  name: string
  description: string
  group: 'escritorio' | 'memoria' | 'interfaz' | 'agentes' | 'información' | 'teléfono' | 'rutinas' | 'conversaciones' | 'habilidades'
  params: Record<string, Param>
  /** What JARVIS announces before acting. */
  say: (a: Record<string, string>) => string
  /** Returns the question to ask when the action needs explicit permission. */
  confirm?: (a: Record<string, string>) => string | undefined | Promise<string | undefined>
  run: (a: Record<string, string>, signal: AbortSignal) => Promise<string> | string
  available?: () => boolean
  /** What to tell someone who asks for it while it is not available. */
  missing?: string
}

export class Toolbox {
  private tools: Map<string, Tool>

  constructor(tools: Tool[]) {
    this.tools = new Map(tools.map((tool) => [tool.name, tool]))
  }

  /** Validates a request that may come from a model. Every argument is a bounded string. */
  check(name: string, raw: unknown): { tool: Tool; args: Record<string, string> } {
    const tool = this.tools.get(name)
    if (tool?.missing && !tool.available!()) throw new Error(tr(tool.missing))
    if (!tool || tool.available?.() === false) throw new Error(t`La herramienta «${String(name).slice(0, 60)}» no existe.`)
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new Error(t`Los argumentos no son válidos.`)
    const args: Record<string, string> = {}
    for (const [key, value] of Object.entries(raw)) {
      if (!Object.hasOwn(tool.params, key)) throw new Error(t`El argumento «${key.slice(0, 40)}» no existe.`)
      if (value === null || value === '') continue
      if (typeof value !== 'string') throw new Error(t`«${key}» debe ser texto.`)
      const p = tool.params[key]
      const text = value.trim()
      if (text.length > (p.max ?? 300)) throw new Error(t`«${key}» es demasiado largo.`)
      if (/[\0-\x08\x0b-\x1f]/.test(text)) throw new Error(t`«${key}» contiene caracteres no permitidos.`)
      if (p.enum && !p.enum.includes(text)) throw new Error(t`«${key}» debe ser uno de: ${p.enum.join(', ')}.`)
      if (text) args[key] = text
    }
    for (const [key, p] of Object.entries(tool.params)) if (!p.optional && !args[key]) throw new Error(t`Falta «${key}».`)
    return { tool, args }
  }

  group(name: string): Tool['group'] | undefined {
    return this.tools.get(name)?.group
  }

  /** Desktop mode offers fewer tools, which small local models handle noticeably better. */
  forModel(mode: Mode): ToolSpec[] {
    return [...this.tools.values()]
      .filter((tool) => tool.available?.() !== false && (mode !== 'escritorio' || tool.group === 'escritorio' || tool.group === 'información'))
      .map((tool) => ({
        name: tool.name,
        description: tool.description,
        schema: {
          type: 'object',
          properties: Object.fromEntries(Object.entries(tool.params).map(([k, p]) => [k, { type: 'string', description: p.description, ...(p.enum ? { enum: p.enum } : {}) }])),
          required: Object.entries(tool.params).flatMap(([k, p]) => (p.optional ? [] : [k])),
          additionalProperties: false,
        },
      }))
  }

  list(): ToolInfo[] {
    return [...this.tools.values()].filter((tool) => tool.available?.() !== false).map((tool) => ({ name: tool.name, description: tool.description, group: tool.group, confirms: !!tool.confirm }))
  }
}
