import { t } from '../shared/i18n'
import { fold } from '../shared/text'
import type { Thread, ThreadInfo, Turn } from '../shared/types'
import type { Store } from './memory/store'

/** Conversations that nobody asked to keep: they live in memory only, and this many at most. */
const LOOSE = 50
const MESSAGES = 1000

const blank = (): Thread => ({ id: 0, title: '', at: 0, kept: false, messages: [] })

/**
 * The conversations of the assistant. Only the ones the user keeps are written to disk.
 * shortcut: the kept ones are all in memory too, read them one by one when somebody has thousands.
 */
export class Threads {
  private all: Thread[] = []
  current!: Thread

  constructor(private store: Store, private keepAll: () => boolean, private changed: () => void) {
    this.load()
  }

  /** Back to what is on disk, with a new conversation. The loose ones are gone. */
  load(): void {
    this.all = this.store.threads()
    this.current = blank()
  }

  /** The current conversation has more messages. The first ones make it exist. */
  grew(): void {
    const c = this.current
    if (!c.id) {
      c.id = Math.max(0, ...this.all.map((x) => x.id)) + 1
      c.title = c.messages[0].content.replace(/\s+/g, ' ').slice(0, 60)
      c.kept = this.keepAll()
    }
    c.at = Date.now()
    c.messages.splice(0, c.messages.length - MESSAGES)
    this.all = [c, ...this.all.filter((x) => x !== c)]
    const oldest = this.all.filter((x) => !x.kept)[LOOSE]
    this.all = this.all.filter((x) => x !== oldest)
    if (c.kept) this.store.saveThread(c)
    this.changed()
  }

  /** With 0, a new one. */
  open(id: number): Thread {
    this.current = id ? this.get(id) : blank()
    this.changed()
    return this.current
  }

  keep(id: number, on: boolean): Thread {
    const thread = this.get(id)
    thread.kept = on
    if (on) this.store.saveThread(thread)
    else this.store.removeThread(id)
    this.changed()
    return thread
  }

  remove(id: number): void {
    this.store.removeThread(id)
    this.all = this.all.filter((x) => x.id !== id)
    this.changed()
  }

  /** Newest first. With text, the ones that have all its words. */
  list(query = ''): ThreadInfo[] {
    const words = fold(query).split(/\s+/).filter(Boolean)
    return this.all
      .filter((x) => !words.length || words.every((w) => fold(`${x.title}\n${x.messages.map((m) => m.content).join('\n')}`).includes(w)))
      .map((x) => ({ id: x.id, title: x.title, at: x.at, kept: x.kept, current: x === this.current }))
  }

  /** From a backup. The ones that are already here, even if they have gone on, stay as they are. Returns how many are new. */
  restore(found: Omit<Thread, 'id' | 'kept'>[]): number {
    // Message by message, as a tree: comparing each one with all the others would take seconds.
    interface Step { next: Map<string, Step>; end?: boolean }
    const root: Step = { next: new Map() }
    const key = (m: Turn) => `${m.role} ${m.content}`
    for (const { messages } of this.all) {
      let at = root
      for (const m of messages) {
        if (!at.next.has(key(m))) at.next.set(key(m), { next: new Map() })
        at = at.next.get(key(m))!
      }
      if (at !== root) at.end = true
    }
    // The same one, or one that is the beginning of the other.
    const known = (x: { messages: Turn[] }) => {
      let at: Step | undefined = root
      for (const m of x.messages) {
        at = at.next.get(key(m))
        if (!at || at.end) return !!at
      }
      return true
    }
    const next = Math.max(0, ...this.all.map((x) => x.id)) + 1
    const fresh = found.filter((x) => !known(x)).map((x, i) => ({ ...x, id: next + i, kept: true }))
    for (const x of fresh) this.store.saveThread(x)
    this.all = [...this.all, ...fresh].sort((a, b) => b.at - a.at)
    return fresh.length
  }

  private get(id: number): Thread {
    const thread = this.all.find((x) => x.id === id)
    if (!thread) throw new Error(t`Esa conversación ya no existe.`)
    return thread
  }
}
