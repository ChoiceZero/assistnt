import { parseCommand } from '../shared/commands'
import { t } from '../shared/i18n'
import { cleanRoutine, due, type Routine, type RoutineDraft } from '../shared/routines'
import { fold } from '../shared/text'
import type { Level, MainEvent, Reply, Settings } from '../shared/types'
import { nextAction, type Assistant } from './ai/assistant'
import type { Store } from './memory/store'

const MINUTE = 60_000
/** After this long asleep, an hour that has passed is not worth it any more. */
const LATE = 10 * MINUTE
const MAIL_EVERY = 5 * MINUTE

interface Deps {
  store: Store
  /** Its own one, so that a routine and the user do not interrupt each other. */
  assistant: Assistant
  settings: () => Settings
  apps: () => string[]
  /** Nothing runs with the application closed: nobody would hear it and nothing could touch the computer. */
  connected: () => boolean
  emit: (e: MainEvent) => void
  /** Highest number among the matching messages; undefined without a mailbox. */
  newestMail: (about: string) => Promise<number | undefined>
  /** Programs with a window. */
  openApps: () => Promise<string[]>
  log: (m: string) => void
}

/** Lists of orders that run when asked or when something happens. */
export class Routines {
  /** Supervision of the routine in progress. */
  level: Level | '' = ''
  private list: Routine[] = []
  private queue: { id: number; auto: boolean }[] = []
  /** Changes with every stop: what was about to start before it no longer does. */
  private turn = 0
  /** Highest number given: one that is deleted is not used again, or what was waiting for it would run another. */
  private top = 0
  private abort?: AbortController
  private current?: number
  private last = Date.now()
  /** When each interval began, and when each mailbox was last looked at. */
  private since = new Map<number, number>()
  private mail = new Map<number, number>()
  private open?: Set<string>
  private ticking = false

  constructor(private d: Deps) {
    this.load()
  }
  /** Again after an import, too: it writes them directly. */
  load(): void {
    this.list = []
    this.since.clear()
    this.mail.clear()
    try {
      const saved = JSON.parse(this.d.store.get('routines') ?? '[]') as Routine[]
      this.list = saved.map((r) => ({ ...cleanRoutine(r), id: r.id, last: r.last }))
    } catch (e) {
      this.d.log(`Las rutinas guardadas estaban dañadas: ${(e as Error).message}`)
    }
    this.top = Math.max(this.top, ...this.list.map((r) => r.id))
    this.current = undefined // the one in progress belonged to the previous list
    this.d.emit({ type: 'routines' })
  }

  all = (): (Routine & { running: boolean })[] => this.list.map((r) => ({ ...r, running: r.id === this.current }))

  find(name: string): Routine {
    const wanted = fold(name)
    const found = this.list.find((r) => fold(r.name) === wanted) ?? this.list.filter((r) => fold(r.name).includes(wanted))
    if (Array.isArray(found) && found.length !== 1) throw new Error(found.length ? t`Hay varias rutinas parecidas a «${name}».` : t`No tengo ninguna rutina llamada «${name}».`)
    return Array.isArray(found) ? found[0] : found
  }

  /** With id 0 it is a new one. */
  save(id: number, raw: unknown): Routine {
    const draft: RoutineDraft = cleanRoutine(raw)
    if (this.list.some((r) => r.id !== id && fold(r.name) === fold(draft.name))) throw new Error(t`Ya hay una rutina llamada «${draft.name}».`)
    const old = this.list.find((r) => r.id === id)
    if (id && !old) throw new Error(t`Esa rutina ya no existe.`)
    if (!old && this.list.length >= 100) throw new Error(t`Ya hay cien rutinas.`)
    const routine: Routine = { ...draft, id: old?.id ?? ++this.top, last: old?.last }
    this.since.delete(routine.id)
    this.mail.delete(routine.id)
    this.keep(old ? this.list.map((r) => (r === old ? routine : r)) : [...this.list, routine])
    if (!routine.enabled) this.queue = this.queue.filter((q) => q.id !== routine.id || !q.auto)
    return routine
  }
  remove = (id: number) => this.keep(this.list.filter((r) => r.id !== id))
  private keep(list: Routine[]): void {
    this.d.store.set('routines', JSON.stringify(list))
    this.list = list
    this.d.emit({ type: 'routines' })
  }

  /** Asked for by the user. */
  run(id: number): void {
    if (!this.list.some((r) => r.id === id)) throw new Error(t`Esa rutina ya no existe.`)
    if (this.abort) throw new Error(t`Ya hay una rutina en marcha. Espera a que termine o di «para».`)
    const { turn } = this
    setImmediate(() => this.push(id, turn, false)) // after the answer that announces it
  }
  cancel(): void {
    this.turn++
    this.queue = []
    this.abort?.abort()
    this.d.assistant.cancel()
  }

  private push(id: number, turn = this.turn, auto = true): void {
    if (turn !== this.turn) return
    if (this.current !== id && !this.queue.some((q) => q.id === id)) this.queue.push({ id, auto })
    void this.work()
  }
  /** One at a time, in order. */
  private async work(): Promise<void> {
    if (this.abort) return
    const { signal } = (this.abort = new AbortController())
    while (this.queue.length && !signal.aborted) {
      const { id, auto } = this.queue.shift()!
      if (auto && !this.d.settings().routines.enabled) continue
      await this.play(id, signal).catch((e: Error) => this.d.log(`Rutinas: ${e.message}`)) // the disk may be full
    }
    this.abort = undefined
    if (this.queue.length) void this.work()
  }

  private async play(id: number, signal: AbortSignal): Promise<void> {
    const r = this.list.find((x) => x.id === id)
    if (!r) return
    const { emit, settings, assistant } = this.d
    const action = { type: 'tool', id: nextAction(), name: 'routine', say: t`Rutina «${r.name}»` } as const
    this.current = id
    this.level = r.level
    emit({ ...action, status: 'running' })
    emit({ type: 'routines' })
    let failed = ''
    let text = ''
    try {
      for (const step of r.steps) {
        const reply = await this.step(step, signal)
        assistant.cancel() // a question left without an answer must not swallow the next step
        if (signal.aborted) break
        if (!reply.text) continue
        text = reply.text.split('\n')[0]
        emit({ type: 'routine', reply })
        if (!reply.error) continue
        failed ||= text
        if (settings().routines.stopOnError) break
      }
    } catch (e) {
      failed = (e as Error).message
    }
    if (signal.aborted) failed = t`Detenida.`
    assistant.clear()
    this.level = ''
    emit({ ...action, status: failed ? 'error' : 'ok' })
    if (this.current !== id) return // the list was replaced meanwhile
    this.current = undefined
    this.keep(this.list.map((x) => (x.id === id ? { ...x, last: { at: Date.now(), ok: !failed, text: (failed || text).slice(0, 200) } } : x)))
  }

  private async step(text: string, signal: AbortSignal): Promise<Reply> {
    const wait = /^espera (\d{1,4}) (segundo|minuto)s?$/.exec(fold(text))
    if (wait) {
      await new Promise<void>((ok) => {
        const timer = setTimeout(ok, Number(wait[1]) * (wait[2] === 'minuto' ? MINUTE : 1000))
        signal.addEventListener('abort', () => (clearTimeout(timer), ok()), { once: true })
      })
      return { text: '' }
    }
    const say = /^di(?: que)? ([\s\S]+)$/i.exec(text)
    if (say && !parseCommand(text, this.d.apps())) return { text: say[1] }
    // shortcut: with Claude Code or Codex as the brain, a message from the user stops this step; give agent_chat one stop per caller if it bothers
    return this.d.assistant.handle(text)
  }

  /** The application has just been opened. */
  opened(): void {
    if (this.d.settings().routines.enabled) for (const r of this.list) if (r.enabled && r.trigger.type === 'start') this.push(r.id)
  }

  /** Called every few seconds. */
  async tick(now = Date.now()): Promise<void> {
    if (this.ticking) return
    this.ticking = true
    const { turn } = this
    try {
      const from = Math.max(this.last, now - LATE)
      this.last = now
      if (!this.d.connected() || !this.d.settings().routines.enabled) {
        // What happened meanwhile does not count as new afterwards.
        this.since.clear()
        this.mail.clear()
        this.open = undefined
        return
      }
      const active = this.list.filter((r) => r.enabled)
      for (const { id, trigger } of active) {
        if (trigger.type === 'time' && due(trigger, from, now)) {
          if (!trigger.days.length) this.keep(this.list.map((r) => (r.id === id ? { ...r, enabled: false } : r)))
          this.push(id)
        }
        if (trigger.type === 'every') {
          const began = this.since.get(id) ?? now
          const fire = now - began >= trigger.minutes * MINUTE
          this.since.set(id, fire ? now : began)
          if (fire) this.push(id)
        }
      }
      await this.watchApps(active, turn)
      await this.watchMail(active, now, turn)
    } finally {
      this.ticking = false
    }
  }

  private async watchApps(active: Routine[], turn: number): Promise<void> {
    if (!active.some((r) => r.trigger.type === 'app')) return void (this.open = undefined)
    const names = await this.d.openApps().catch(() => null)
    if (!names) return
    const before = this.open
    this.open = new Set(names.map(fold))
    if (!before) return
    const fresh = [...this.open].filter((n) => !before.has(n))
    for (const r of active) if (r.trigger.type === 'app' && fresh.some((n) => n.includes(fold((r.trigger as { name: string }).name)))) this.push(r.id, turn)
  }

  private async watchMail(active: Routine[], now: number, turn: number): Promise<void> {
    for (const r of active) {
      if (r.trigger.type !== 'mail' || now - (this.since.get(r.id) ?? 0) < MAIL_EVERY) continue
      this.since.set(r.id, now)
      try {
        const newest = await this.d.newestMail(r.trigger.about)
        if (newest === undefined) continue
        const before = this.mail.get(r.id)
        this.mail.set(r.id, newest)
        if (before !== undefined && newest > before) this.push(r.id, turn)
      } catch (e) {
        this.d.log(`Rutina ${r.id}: ${(e as Error).message}`) // not its name: erasing the data does not reach the log
      }
    }
  }
}
