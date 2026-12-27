import type { PanelId, PanelLayout } from '../shared/types'
import { call } from './bridge'
import { get, PANEL_DEFAULTS, set } from './store'

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))
const valid = (l: PanelLayout) => [l.x, l.y, l.w, l.h].every(Number.isFinite)

let timer = 0
/** Positions are saved shortly after the last change, not on every step of a drag. */
function update(id: PanelId, change: Partial<PanelLayout>): void {
  const panels = { ...get().panels, [id]: { ...get().panels[id], ...change } }
  set({ panels })
  clearTimeout(timer)
  timer = window.setTimeout(() => void call('settings:patch', { ui: { panels } }).catch(() => {}), 400)
}

/** Width of the side bar; the rest of the window belongs to the panels. */
export const RAIL = 84
export const stageWidth = () => innerWidth - RAIL

export function restorePanels(): void {
  const saved = get().settings.ui.panels
  const panels = { ...PANEL_DEFAULTS }
  for (const id of Object.keys(panels) as PanelId[]) if (saved[id] && valid(saved[id])) panels[id] = { ...panels[id], ...saved[id] }
  panels.ventanas = { ...panels.ventanas, open: false } // what it had is not there any more
  set({ panels })
  restoreOrder()
}
export function resetPanels(): void {
  for (const id of Object.keys(PANEL_DEFAULTS) as PanelId[]) update(id, PANEL_DEFAULTS[id])
  restoreOrder()
}
/** Leaves only the hologram. */
export function closePanels(): void {
  for (const id of get().order) update(id, { open: false })
  set({ order: [], menu: false })
}
const restoreOrder = () => set({ order: (Object.keys(get().panels) as PanelId[]).filter((id) => get().panels[id].open).reverse() })

export const activePanel = (): PanelId | undefined => get().order.at(-1)

export function focusPanel(id: PanelId): void {
  if (activePanel() !== id) set({ order: [...get().order.filter((p) => p !== id), id] })
}
export function openPanel(id: PanelId): void {
  update(id, { open: true })
  focusPanel(id)
  set({ menu: false })
}
export function closePanel(id: PanelId): void {
  update(id, { open: false })
  set({ order: get().order.filter((p) => p !== id) })
}
/** Height of the bar at the top. */
const HEADER = 65
/** Moves its centre without covering the side bar or losing the title and the button that closes it, by which it is brought back. */
function place(id: PanelId, change: Partial<PanelLayout>): void {
  const { x, y, w, h } = { ...get().panels[id], ...change }
  const { scale } = get().settings.ui
  const right = Math.max(0.5, 1 - (w * scale) / 2 / stageWidth())
  const top = Math.min(0.5, (HEADER + (Math.min(h * scale, innerHeight - 140) / 2)) / innerHeight)
  update(id, { ...change, x: clamp(x, 1 - right, right), y: clamp(y, top, 0.92) })
}
export function movePanel(id: PanelId, dx: number, dy: number): void {
  const p = get().panels[id]
  place(id, { x: p.x + dx, y: p.y + dy })
}
export function resizePanel(id: PanelId, w: number, h: number): void {
  const scale = get().settings.ui.scale
  place(id, { w: clamp(w, 280, (stageWidth() * 0.95) / scale), h: clamp(h, 200, (innerHeight * 0.86) / scale) })
}
