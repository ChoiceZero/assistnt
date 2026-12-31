import { parseCommand } from '../../shared/commands'
import { t, tr } from '../../shared/i18n'
import { PROVIDERS } from '../../shared/providers'
import type { Skill } from '../../shared/skills'
import { parseSlash, splitSlash } from '../../shared/slash'
import { questionFor } from '../../shared/supervision'
import type { Level, MainEvent, Reply, Settings } from '../../shared/types'
import type { Store } from '../memory/store'
import { brief, menu } from '../skills'
import type { Tool, Toolbox } from '../tools/toolbox'
import { shrink } from './headroom'
import { context, persona } from './persona'
import { chat, ProviderError, type Brain, type Msg } from './providers'

let actions = 0
/** Numbers what the interface shows as in progress. */
export const nextAction = () => ++actions

/** What the model reads for «/name rest». */
const order = (skill: Skill, rest: string, contextTokens: number) => `${brief(skill, contextTokens)}\n\n${rest || 'Adelante.'}`

interface Deps {
  store: Store
  tools: Toolbox
  settings: () => Settings
  /** Names of the programs the user added. */
  apps: () => string[]
  /** Every program of the computer, by name. */
  programs?: () => string[]
  /** Names of the user's routines. */
  routines?: () => string[]
  /** The user's skills that are in use. */
  skills?: () => Skill[]
  /** Supervision that replaces the general one; empty for none. */
  level?: () => Level | ''
  brain: () => Brain
  emit: (e: MainEvent) => void
  confirm: (question: string, signal: AbortSignal) => Promise<boolean>
  log: (message: string) => void
  /** The open conversation has more messages. */
  grew?: () => void
}

export class Assistant {
  /** The open conversation. Whoever opened it decides whether it lasts. */
  private talk: Msg[] = []
  private running?: AbortController
  private pending = ''

  constructor(private d: Deps) {}

  cancel(): void {
    this.running?.abort()
    this.pending = ''
  }

  clear(): void {
    this.cancel()
    this.talk = []
  }

  /** Carries on with these messages, and adds to them. What is running goes on: it may be the order to open them. */
  open(messages: Msg[]): void {
    this.pending = ''
    this.talk = messages
  }

  /** Answers one message. A new message interrupts the previous one. */
  async handle(input: string): Promise<Reply> {
    this.running?.abort()
    const run = (this.running = new AbortController())
    const { talk } = this
    const prefix = this.pending
    this.pending = ''
    try {
      if (prefix && /^\W*(cancela|nada|ninguno|d[eé]jalo|olv[ií]dalo)\b/i.test(input)) return { text: t`De acuerdo, lo dejo.` }
      const apps = this.d.apps()
      const programs = this.d.programs?.()
      // An answer to a question, unless it is a complete order by itself.
      const routines = this.d.routines?.()
      const slash = splitSlash(input)
      const read = (text: string) => (splitSlash(text) ? parseSlash(text) : parseCommand(text, apps, routines, programs))
      const command = read(input) ?? (prefix && !slash ? read(prefix + input) : null)
      if (command && 'ask' in command) {
        this.pending = command.prefix
        return { text: tr(command.ask), expectReply: true }
      }
      if (command) {
        const { ok, result } = await this.use(command.tool, command.args, run.signal)
        // Orders about the conversations are not part of any.
        if (this.d.tools.group(command.tool) !== 'conversaciones') this.remember(talk, input, result)
        return { text: result, speech: result.split('\n')[0], error: !ok }
      }
      const skill = slash && this.d.skills?.().find((s) => s.name === slash.name)
      if (slash && !skill) return { text: t`No conozco «/${slash.name}». Escribe «/» para ver las órdenes y tus habilidades.`, error: true }
      let asked = input
      if (skill) try {
        asked = order(skill, slash!.rest, this.d.settings().ai.contextTokens)
      } catch (e) {
        return { text: (e as Error).message, error: true }
      }
      this.d.emit({ type: 'thinking', on: true })
      return await this.think(talk, input, run.signal, asked)
    } catch (e) {
      if (run.signal.aborted) return { text: '' }
      if (e instanceof ProviderError) return { text: t`${e.message} Las órdenes directas, como «activa cámara» o «abre la calculadora», siguen funcionando.`, speech: t`No puedo conectar con mi motor de inteligencia artificial.`, error: true }
      this.d.log(`Asistente: ${(e as Error).stack}`)
      return { text: t`Ha ocurrido un error interno. Lo he anotado en el registro.`, error: true }
    } finally {
      if (this.running === run) this.d.emit({ type: 'thinking', on: false })
    }
  }

  /** The model may have changed the conversation meanwhile: then the turn belongs to neither. */
  private remember(talk: Msg[], input: string, answer: string): void {
    if (talk !== this.talk) return
    talk.push({ role: 'user', content: input }, { role: 'assistant', content: answer })
    this.d.grew?.()
  }

  /** `asked` is what the model reads when it is not the same as what the user has written. */
  private async think(talk: Msg[], input: string, signal: AbortSignal, asked = input): Promise<Reply> {
    const s = this.d.settings()
    const brain = this.d.brain()
    // Agents have tools and permissions of their own.
    const tools = PROVIDERS[s.ai.provider].agent ? [] : this.d.tools.forModel(s.mode)
    const memories = [...new Map([...this.d.store.list('preferencia').slice(0, s.ai.memories), ...this.d.store.search(input, s.ai.memories)].map((m) => [m.id, m])).values()]
    // Rough budget: three characters per token, half the window for history.
    let room = s.ai.contextTokens * 1.5
    const start: Msg[] = []
    // The conversation keeps «/name» as it was written. The instructions go again where the skill was last used, or they would only count for one answer.
    const told = new Set([splitSlash(input)?.name])
    for (const m of talk.slice(-s.ai.historyMessages).reverse()) {
      let { content } = m
      const slash = m.role === 'user' ? splitSlash(content) : null
      const skill = slash && !told.has(slash.name) && this.d.skills?.().find((x) => x.name === slash.name)
      if (skill && skill.body.length < room) {
        told.add(skill.name)
        const whole = order(skill, slash.rest, s.ai.contextTokens)
        if (whole.length < room) content = whole
      }
      if ((room -= content.length) <= 0) break
      start.unshift({ ...m, content } as Msg)
    }
    const turn: Msg[] = [{ role: 'user', content: `[${context(s.mode, s.userName, memories)}]\n\n${asked}` }]
    while (start.length && start[0].role !== 'user') start.shift()

    const system = persona() + (tools.some((tool) => tool.name === 'use_skill') ? menu(this.d.skills?.() ?? [], s.ai.contextTokens) : '')
    /** What has been sent stays as it was sent: Claude rejects its own thinking after a change in what came before. */
    const sent: Msg[] = []
    for (let step = 0; ; step++) {
      const messages = await shrink([...start, ...turn], brain.model, s.ai.headroomUrl, this.d.log)
      messages.splice(0, sent.length, ...sent)
      sent.push(...messages.slice(sent.length))
      const answer = await chat(brain, {
        system: s.ai.instructions ? `${system}\n\nInstrucciones del usuario:\n${s.ai.instructions}` : system, messages, signal,
        tools, last: step >= s.ai.maxSteps,
        temperature: s.ai.temperature, contextTokens: s.ai.contextTokens,
      })
      signal.throwIfAborted()
      if (!answer.calls.length || step >= s.ai.maxSteps) {
        const text = answer.content || t`No he obtenido respuesta. ¿Puedes repetirlo?`
        this.remember(talk, input, text)
        return { text, expectReply: /\?\s*$/.test(text) }
      }
      turn.push({ role: 'assistant', content: answer.content, calls: answer.calls, raw: answer.raw })
      for (const call of answer.calls) {
        const { ok, result } = await this.use(call.name, call.args, signal)
        turn.push({ role: 'tool', id: call.id, name: call.name, content: ok ? result : `ERROR: ${result}`, failed: !ok })
      }
    }
  }

  /** The only way anything gets executed: known tool, valid arguments, confirmation, record. */
  private async use(name: string, raw: unknown, signal: AbortSignal): Promise<{ ok: boolean; result: string }> {
    signal.throwIfAborted()
    const { wipes } = this.d.store
    const id = nextAction()
    let tool: Tool
    let args: Record<string, string>
    try {
      ;({ tool, args } = this.d.tools.check(name, raw))
    } catch (e) {
      this.d.store.logAction(String(name).slice(0, 60), raw, false, (e as Error).message)
      return { ok: false, result: (e as Error).message }
    }
    const say = tool.say(args)
    let ok = false
    let result: string
    this.d.emit({ type: 'tool', id, name, say, status: 'running' })
    try {
      // Asked for even when nobody will read it: this is also where a tool settles on exactly one file, window or memory.
      const own = await tool.confirm?.(args)
      signal.throwIfAborted()
      const { supervision } = this.d.settings()
      const details = Object.values(args).join('\n')
      const question = questionFor(supervision, this.d.level?.() || supervision.level, name, own, `${t`¿Me das permiso? ${say}.`}${details && !say.includes(details) ? `\n${details}` : ''}`)
      if (question && !(await this.d.confirm(question, signal))) result = t`Cancelado: no se ha confirmado la acción.`
      else {
        signal.throwIfAborted()
        result = await tool.run(args, signal)
        ok = true
      }
    } catch (e) {
      result = signal.aborted ? t`Cancelado.` : (e as Error).message
    }
    this.d.emit({ type: 'tool', id, name, say, status: ok ? 'ok' : 'error' })
    // What was running when the user erased everything must not leave a trace afterwards.
    if (wipes === this.d.store.wipes) this.d.store.logAction(name, args, ok, result)
    signal.throwIfAborted()
    return { ok, result }
  }
}
