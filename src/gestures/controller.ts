import type { PanelId } from '../../shared/types'
import { activePanel, closePanel, focusPanel, movePanel, resizePanel, stageWidth } from '../panels'
import { get, live, set } from '../store'
import type { GestureEvent } from './engine'

/** The centre 70 % of the camera covers the whole window, so corners are reachable without leaving the frame. */
const GAIN = 1 / 0.7
export const toScreen = (v: number) => Math.min(1, Math.max(0, (v - 0.5) * GAIN + 0.5))

let grabbed: PanelId | undefined
let target: Element | null = null

function press(el: Element | null): void {
  const control = el?.closest<HTMLElement>('button, a, input, select, textarea, summary, label')
  if (!control || control.matches(':disabled')) return
  control.focus()
  control.click()
}

/** Turns gesture events into the same operations the mouse performs. */
export function applyGesture(e: GestureEvent): void {
  switch (e.type) {
    case 'gesture:open-palm':
      return set({ menu: true })
    case 'gesture:closed-fist': {
      const active = activePanel()
      if (get().menu) set({ menu: false })
      else if (active) closePanel(active)
      return
    }
    case 'gesture:pinch-start':
      target = document.elementFromPoint(toScreen(e.x) * innerWidth, toScreen(e.y) * innerHeight)
      grabbed = target?.closest<HTMLElement>('[data-panel]')?.dataset.panel as PanelId | undefined
      if (grabbed) focusPanel(grabbed)
      return
    case 'gesture:move': {
      const id = e.source === 'pinch' ? grabbed : activePanel()
      if (id && !get().menu) movePanel(id, e.dx * (e.source === 'pinch' ? (GAIN * innerWidth) / stageWidth() : 1), e.dy * (e.source === 'pinch' ? GAIN : 1))
      return
    }
    case 'gesture:pinch-end':
      if (e.tap) press(target)
      target = null
      grabbed = undefined
      return
    case 'gesture:two-hands-spread':
    case 'gesture:two-hands-contract': {
      const id = activePanel()
      if (!id) return void (live.coreScale = Math.min(1.6, Math.max(0.6, live.coreScale * e.ratio)))
      const { w, h } = get().panels[id]
      return resizePanel(id, w * e.ratio, h * e.ratio)
    }
    case 'gesture:cancel':
      target = null
      grabbed = undefined
  }
}
