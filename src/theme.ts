import { useSyncExternalStore } from 'react'
import type { Settings } from '../shared/types'

type Rgb = [number, number, number]
const ACCENTS = { electrico: '#2f8dff', cian: '#14d8f5', hielo: '#96c8ff' }
export const DARK: Rgb = [2, 6, 13]
export const LIGHT: Rgb = [238, 243, 249]

const luminance = (c: Rgb) => c.map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0)
export function contrast(a: Rgb, b: Rgb): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}

/** The accent colour, moved towards black or white until lines and icons drawn with it can be seen on the background. */
export function accent(ui: Pick<Settings['ui'], 'theme' | 'accent'>, light: boolean): Rgb {
  const hex = ui.theme === 'propio' ? ui.accent : ACCENTS[ui.theme]
  const chosen = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb
  const [back, end] = light ? [LIGHT, 0] : [DARK, 255]
  for (let step = 0; ; step += 0.05) {
    const color = chosen.map((v) => Math.round(v + (end - v) * step)) as Rgb
    if (step >= 1 || contrast(color, back) >= 3) return color
  }
}

const system = matchMedia('(prefers-color-scheme: light)')
const watch = (changed: () => void) => (system.addEventListener('change', changed), () => system.removeEventListener('change', changed))
export function useLight(look: Settings['ui']['look']): boolean {
  const light = useSyncExternalStore(watch, () => system.matches)
  return look === 'auto' ? light : look === 'claro'
}
