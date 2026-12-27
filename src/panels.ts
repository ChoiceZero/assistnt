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
export function movePanel(id: PanelId, dx: number, dy: number): void {
  const p = get().panels[id]
  update(id, { x: clamp(p.x + dx, 0.04, 0.96), y: clamp(p.y + dy, 0.08, 0.92) })
}
export function resizePanel(id: PanelId, w: number, h: number): void {
  const scale = get().settings.ui.scale
  update(id, { w: clamp(w, 280, (stageWidth() * 0.95) / scale), h: clamp(h, 200, (innerHeight * 0.86) / scale) })
}
