import { host } from './bridge'
import { set } from './store'

let timer = 0
/** Remembers what is about to happen, so that it can be cancelled from anywhere. */
export function counting(action: string, said = ''): void {
  if (action === 'bloquear') return // it happens at once, and does not stop the other
  clearTimeout(timer)
  set({ countdown: action === 'cancelar' ? '' : said })
  if (action === 'cancelar') return
  // The native side waits 15 seconds. If this still runs afterwards, the computer may have refused.
  // shortcut: a refusal that takes longer, like a password asked by the system, goes unsaid; send it from the native side if it matters
  timer = window.setTimeout(() => {
    set({ countdown: '' })
    // Loaded then: from the start, each would need the other to begin.
    void host.powerFailure().then(async (why) => why && (await import('./jarvis')).fail(why)).catch(() => {})
  }, 18_000)
}
