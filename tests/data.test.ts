import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Store } from '../core/memory/store'
import { exportData, readBackup } from '../core/data'
import { updates } from '../core/updates'
import { Toolbox } from '../core/tools/toolbox'
import { APP } from '../shared/app'
import { at, FIELDS, kindOf } from '../shared/fields'
import { defaults, merge, RANGES } from '../shared/settings'
import { compare } from '../shared/version'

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
  it('no falta ninguno en el panel que los muestra todos', () => {
    const maps = ['ai.baseUrl', 'ai.model']
    // Edited elsewhere: function by function in Supervisión, and by moving the panels.
    const apart = ['supervision.ask', 'ui.panels']
    const paths = (o: object, at = ''): string[] => Object.entries(o).flatMap(([k, v]) => {
      const path = at + k
      return typeof v === 'object' && !maps.includes(path) && !apart.includes(path) ? paths(v, `${path}.`) : [path]
    })
    const shown = Object.values(FIELDS).flat()
    expect(shown.map((f) => f.path).sort()).toEqual(paths(defaults).filter((p) => !apart.includes(p)).sort())
    for (const f of shown) if (typeof at(defaults, f.path) === 'number' && kindOf(f) !== 'choice') expect(RANGES, f.path).toHaveProperty([f.path])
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

it('cada enlace del proyecto está entre los que abre la parte nativa', () => {
  const native = readFileSync('src-tauri/src/main.rs', 'utf8')
  for (const url of [APP.repo, ...APP.developers.map((d) => d.url), ...APP.support.map((s) => s.url)]) expect(native).toContain(`"${url}"`)
})

it('estadísticas: por día de aquí, con los días vacíos', () => {
  const s = new Store(':memory:')
  s.countOrder(new Date(2026, 1, 28, 23, 59))
  s.countOrder(new Date(2026, 2, 1, 0, 1))
  s.countOrder(new Date(2026, 2, 1, 12))
  s.countOrder(new Date(2025, 0, 1))
  s.save('tarea', 'pan')
  s.save('personal', 'Ana')
  s.update(s.list('tarea')[0].id, 'pan', true)
  s.logAction('x', {}, true, '')
  s.logAction('x', {}, false, '')
  const { orders, ...rest } = s.stats(new Date(2026, 2, 1, 13))
  expect(rest).toEqual({ memories: 1, tasks: 1, tasksDone: 1, actions: 2, actionsOk: 1 })
  expect([orders.length, orders[0].day, orders[12], orders[13]]).toEqual([14, '2026-02-16', { day: '2026-02-28', count: 1 }, { day: '2026-03-01', count: 2 }])
})

describe('copia de los datos', () => {
  const routine = { id: 1, name: 'Día', steps: ['qué hora es'], trigger: { type: 'manual' as const }, enabled: true, level: 'aceptar' as const }
  const memory = { category: 'personal' as const, text: 'Ana', done: false, updatedAt: 5 }
  const skill = { name: 'resumen', description: 'Resume', body: 'En tres frases.', enabled: false }
  const thread = { title: 'Faros', at: 7, messages: [{ role: 'user' as const, content: 'Faros' }, { role: 'assistant' as const, content: 'Hay muchos.' }] }
  const file = (change: object) => JSON.stringify({ ...JSON.parse(exportData({ settings: merge(defaults, { userName: 'Yo', supervision: { level: 'aceptar' } }), memories: [memory], routines: [routine], skills: [skill], threads: [thread] })), ...change })
  it('vuelve igual, salvo los permisos', () => {
    const back = readBackup(file({}), defaults)
    expect(back.memories).toEqual([memory])
    expect(back.settings).toEqual({ ...defaults, userName: 'Yo' })
    expect(back.routines).toEqual([{ ...routine, level: '' }])
    expect(back.skills).toEqual([skill])
  })
  it('una más antigua, sin algún apartado, vale', () => expect(readBackup('{"app":"jarvis","formatVersion":1}', defaults)).toEqual({ settings: defaults, memories: [], routines: [], skills: [], threads: [] }))
  it.each([['{"app":', 'dañado'], ['{}', 'no es una copia'], ['null', 'no es una copia'], [file({ formatVersion: 2 }), 'más nueva'], [file({ memories: [{ ...memory, category: 'x' }] }), 'dañado'], [file({ memories: [null] }), 'dañado'], [file({ memories: {} }), 'dañado'], [file({ routines: [{ name: 'x' }] }), 'tres letras'], [file({ skills: [{ ...skill, body: '' }] }), 'instrucciones']])(
    'rechaza %.40s', (text, why) => expect(() => readBackup(text, defaults)).toThrow(why))
  it('si algo falla a medias, no cambia nada', () => {
    const s = new Store(':memory:')
    s.save('personal', 'Ana')
    expect(() => s.transaction(() => (s.clearMemories(), s.restore({ ...memory, category: 'nada' as never })))).toThrow()
    expect(s.list()).toHaveLength(1)
    s.wipe()
    expect([s.list(), s.search('Ana')]).toEqual([[], []])
  })
})

describe('versiones', () => {
  afterEach(() => vi.unstubAllGlobals())
  it('se comparan por números, y las de prueba van antes', () => {
    const order = ['0.1.0', '2026.9.10', '2026.12.1', '2026.12.2-nightly.2', '2026.12.2-nightly.10', '2026.12.2', '2027.1.1']
    expect([...order].reverse().sort(compare)).toEqual(order)
    expect(compare('v2026.12.1', '2026.12.1')).toBe(0)
  })
  it('pregunta una vez al día y no ofrece las de prueba a quien no las usa', async () => {
    const list = [{ tag_name: '2026.12.1', published_at: '', body: 'a', prerelease: false }, { tag_name: '2026.12.2-nightly.1', published_at: '', body: null, prerelease: true }, { tag_name: 'otra', published_at: '', body: '', prerelease: false }]
    const fetch = vi.fn(async () => Response.json(list))
    vi.stubGlobal('fetch', fetch)
    const s = new Store(':memory:')
    expect((await updates(s, 'stored', '')).at).toBe(0)
    expect(fetch).not.toHaveBeenCalled()
    expect((await updates(s, 'daily', '', '0.1.0')).newer).toBe('2026.12.1')
    expect((await updates(s, 'daily', '', '2026.12.1')).newer).toBe('')
    expect(fetch).toHaveBeenCalledTimes(1)
    expect((await updates(s, 'now', '', '2026.12.1-nightly.3')).newer).toBe('2026.12.2-nightly.1')
    expect((await updates(s, 'stored', '', '2026.12.1')).newer).toBe('') // going back to the normal ones
  })
})
