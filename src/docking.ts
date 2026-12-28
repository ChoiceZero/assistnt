import type { OpenWindow } from '../shared/types'
import { host } from './bridge'
import { closePanel, openPanel } from './panels'
import { get, set } from './store'

/** Shows inside JARVIS the window of what has just been opened. */
export async function adopt(): Promise<void> {
  if (!get().settings.ui.dock) return
  const w = await host.openedWindow().catch(() => null)
  if (!w) return // it did not show any, or the desktop does not say it
  const { windows } = get()
  set({ windows: windows.some((o) => o.id === w.id) ? windows : [...windows, w], shown: w.id })
  openPanel('ventanas')
}

/** Keeps the ones that are still open, with their current title. Without any left, the panel is not needed. */
function keep(windows: OpenWindow[]): void {
  const { shown } = get()
  if (!windows.length && get().windows.length) closePanel('ventanas')
  set({ windows, shown: windows.some((w) => w.id === shown) ? shown : windows.at(-1)?.id ?? '' })
}
export async function refreshWindows(): Promise<void> {
  const before = get().windows.map((w) => w.id)
  const open = JSON.parse(await host.act('window_list')) as OpenWindow[]
  // One that has arrived meanwhile is not in that list.
  keep(get().windows.flatMap((w) => open.find((o) => o.id === w.id) ?? (before.includes(w.id) ? [] : [w])))
}

const drop = (id: string) => keep(get().windows.filter((w) => w.id !== id))
/** It becomes a normal window again. */
export function release(id: string): void {
  drop(id)
  // After the panel has let go of it, which sends it behind.
  setTimeout(() => void host.act('window', { action: 'switch', title: id }).catch(() => {}), 200)
}
/** The desktop may refuse to move it, as Windows with programs running as administrator. */
export const refused = drop
