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

it('un color que no lo es se ignora', () => {
  expect(merge(defaults, { ui: { accent: 'red; }' } }).ui.accent).toBe(defaults.ui.accent)
  expect(merge(defaults, { ui: { accent: '#AABBCC' } }).ui.accent).toBe('#AABBCC')
})
