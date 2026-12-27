import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { Store } from '../electron/memory/store'
import { Toolbox } from '../electron/tools/toolbox'
import { defaults, merge, RANGES } from '../shared/settings'

describe('memoria', () => {
  it('guarda, busca sin acentos, actualiza y borra', () => {
    const s = new Store(':memory:')
    s.save('personal', 'Mi café favorito es el cortado')
    s.save('tarea', 'Llamar al dentista')
    expect(s.search('cafe')[0].text).toContain('café')
    expect(s.search('qué café me gusta')).toHaveLength(1)
    const [m] = s.search('dentista')
    s.update(m.id, 'Llamar al médico', true)
    expect(s.search('dentista')).toHaveLength(0)
    expect(s.search('médico')[0].done).toBe(true)
    s.remove(m.id)
    expect(s.list()).toHaveLength(1)
    s.clearMemories()
    expect(s.search('cafe')).toHaveLength(0)
  })
  it('no duplica, ni al guardar ni al editar', () => {
    const s = new Store(':memory:')
    s.save('personal', 'Vivo en Bilbao')
    s.save('personal', 'vivo en BILBAO.')
    expect(s.list()).toHaveLength(1)
    s.save('personal', 'Tengo un gato')
    expect(() => s.update(s.search('gato')[0].id, 'Vivo en Bilbao', false)).toThrow('Ya hay')
  })
  it('trata la sintaxis de búsqueda como texto', () => {
    const s = new Store(':memory:')
    s.save('personal', 'algo')
    expect(() => s.search('"algo" OR * NEAR( -')).not.toThrow()
  })
  it('sobrevive a un reinicio', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'jarvis-')), 'a.db')
    const a = new Store(file)
    a.save('preferencia', 'Prefiero respuestas cortas')
    a.set('settings', '{"x":1}')
    a.close()
    const b = new Store(file)
    expect(b.search('respuestas')).toHaveLength(1)
    expect(b.get('settings')).toBe('{"x":1}')
    b.close()
  })
})

describe('ajustes', () => {
  it('ignora claves y tipos que no existen y limita los números', () => {
    const s = merge(defaults, { userName: 'Ana', voice: { volume: 9, rate: 'x' }, ai: { provider: 'malo', model: { ollama: 'a' } }, nuevo: 1, mode: 'silencioso' })
    expect(s).toMatchObject({ userName: 'Ana', mode: 'silencioso', voice: { volume: 1, rate: 1 }, ai: { provider: 'ollama', model: { ollama: 'a' } } })
    expect(s).not.toHaveProperty('nuevo')
    expect(defaults.voice.volume).toBe(0.9)
  })
  it('no contamina prototipos', () => {
    merge(defaults, JSON.parse('{"__proto__":{"x":1},"ai":{"model":{"__proto__":{"x":1}}}}'))
    expect(({} as { x?: number }).x).toBeUndefined()
  })
  it('todos los rangos existen y contienen su valor inicial', () => {
    for (const [path, [min, max]] of Object.entries(RANGES)) {
      const v = path.split('.').reduce<any>((o, k) => o[k], defaults)
      expect(v, path).toBeGreaterThanOrEqual(min)
      expect(v, path).toBeLessThanOrEqual(max)
    }
  })
})

describe('validación de herramientas', () => {
  const box = new Toolbox([{ name: 'abrir', description: '', group: 'escritorio', params: { que: { description: '', enum: ['a', 'b'] }, nota: { description: '', max: 5, optional: true } }, say: () => '', run: () => '' }])
  it('acepta lo correcto', () => expect(box.check('abrir', { que: 'a', nota: null }).args).toEqual({ que: 'a' }))
  it.each([
    ['powershell', { que: 'a' }], ['toString', {}], ['abrir', { que: 'c' }], ['abrir', {}], ['abrir', { que: 'a', extra: 'x' }], ['abrir', { que: 'a', constructor: 'x' }],
    ['abrir', { que: 1 }], ['abrir', { que: 'a', nota: 'demasiado' }], ['abrir', { que: 'a', nota: 'a\0' }], ['abrir', null], ['abrir', ['a']], ['abrir', 'a'],
  ])('rechaza %s %j', (name, args) => expect(() => box.check(name, args)).toThrow())
})
