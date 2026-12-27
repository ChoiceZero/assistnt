import { readFileSync } from 'node:fs'
import { expect, it, vi } from 'vitest'
import { defaults, merge } from '../shared/settings'

it('cualquier color de acento se distingue del fondo, claro u oscuro', async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  const { accent, contrast, DARK, LIGHT } = await import('../src/theme')
  for (const hex of ['#000000', '#ffffff', '#ffff00', '#0000ff', '#14d8f5']) {
    expect(contrast(accent({ theme: 'propio', accent: hex }, false), DARK), hex).toBeGreaterThanOrEqual(3)
    expect(contrast(accent({ theme: 'propio', accent: hex }, true), LIGHT), hex).toBeGreaterThanOrEqual(3)
  }
  expect(accent({ theme: 'electrico', accent: '#000000' }, false)).toEqual([47, 141, 255])
})

it('el naranja y los avisos se leen sobre el fondo, claro u oscuro', async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  const { contrast, DARK, LIGHT } = await import('../src/theme')
  const css = readFileSync('src/styles.css', 'utf8')
  for (const name of ['hot', 'good', 'wrong']) {
    const found = [...css.matchAll(new RegExp(`--${name}: (\\d+) (\\d+) (\\d+);`, 'g'))].map((m) => m.slice(1).map(Number) as [number, number, number])
    expect(found, name).toHaveLength(2)
    expect(contrast(found[0], DARK), name).toBeGreaterThanOrEqual(4.5)
    expect(contrast(found[1], LIGHT), name).toBeGreaterThanOrEqual(4.5)
  }
})

it('un color que no lo es se ignora', () => {
  expect(merge(defaults, { ui: { accent: 'red; }' } }).ui.accent).toBe(defaults.ui.accent)
  expect(merge(defaults, { ui: { accent: '#AABBCC' } }).ui.accent).toBe('#AABBCC')
})
