import type { AddressInfo } from 'node:net'
import { createServer } from 'node:http'
import { afterEach, describe, expect, it } from 'vitest'
import { Assistant } from '../core/ai/assistant'
import { shrink } from '../core/ai/headroom'
import { Store } from '../core/memory/store'
import { brief, menu, Skills } from '../core/skills'
import { Toolbox } from '../core/tools/toolbox'
import { setLanguage } from '../shared/i18n'
import { defaults } from '../shared/settings'
import { cleanSkill, parseSkill } from '../shared/skills'
import { parseSlash, SLASH } from '../shared/slash'

afterEach(() => void setLanguage('es', 'es-ES'))
const skill = { name: 'Resumen semanal', description: 'Resume la semana', body: 'Tres frases.', enabled: true }

describe('habilidades', () => {
  it('lee un SKILL.md, también con la descripción en varias líneas', () => {
    expect(parseSkill('---\nname: pdf\ndescription: "Lee \\"PDF\\""\nlicense: MIT\n---\n# Pasos\n---\nfin')).toEqual({ name: 'pdf', description: 'Lee "PDF"', body: '# Pasos\n---\nfin', enabled: true })
    expect(parseSkill('\uFEFF---\r\nname: pdf\r\ndescription: >-\r\n  Lee archivos\r\n  PDF: todos\r\nmetadata:\r\n  description: otra\r\n---\r\nPasos')).toMatchObject({ description: 'Lee archivos PDF: todos', body: 'Pasos' })
    expect(parseSkill('---\ndescription: |\n  Uno.\n\n  Dos.\n\nname: pdf\n---\nPasos')).toMatchObject({ name: 'pdf', description: 'Uno. Dos.' })
    expect(() => parseSkill('# Sin cabecera')).toThrow('cabecera')
  })
  it('rechaza lo que no se podría usar', () => {
    expect(cleanSkill(skill).name).toBe('resumen-semanal')
    for (const [change, why] of [[{ name: 'a/b' }, 'letras'], [{ name: '__proto__' }, 'letras'], [{ name: 'help' }, 'ya es una orden'], [{ description: ' ' }, 'cuándo'], [{ body: 'x'.repeat(20_001) }, 'instrucciones'], [{ name: 3 }, 'no válido']] as const) {
      expect(() => cleanSkill({ ...skill, ...change })).toThrow(why)
    }
  })
  it('cambia de nombre sin duplicarse ni pisar otra', () => {
    const s = new Skills(new Store(':memory:'), () => {})
    s.save('', skill)
    s.save('', { ...skill, name: 'otra' })
    expect(() => s.save('otra', skill)).toThrow('ese nombre')
    s.save('otra', { ...skill, name: 'nueva' })
    expect(s.all().map((x) => x.name)).toEqual(['nueva', 'resumen-semanal'])
    expect(s.find('Resumen semanal').body).toBe('Tres frases.')
  })
  it('no llena un contexto pequeño ni recorta las instrucciones', async () => {
    const many = Array.from({ length: 100 }, (_, i) => ({ ...skill, name: `s${i}`, description: 'x'.repeat(1000) }))
    expect(menu(many, 2048).length).toBeLessThan(1300)
    expect(menu([], 2048)).toBe('')
    expect(() => brief({ ...skill, body: 'x'.repeat(4000) }, 2048)).toThrow('no cabe')
    const long = { role: 'tool' as const, id: '1', content: 'x'.repeat(9000), failed: false }
    const [whole, cut] = await shrink([{ ...long, name: 'use_skill' }, { ...long, name: 'otra' }], 'm', '', () => {})
    expect([whole.content.length, cut.content.length < 7000]).toEqual([9000, true])
  })
})

describe('órdenes con barra', () => {
  it.each([
    ['/new', { tool: 'new_thread', args: {} }],
    ['/panel Tus datos', { tool: 'open_panel', args: { panel: 'datos' } }],
    ['/MODE vision', { tool: 'set_mode', args: { mode: 'vision' } }],
    ['/options set ai.instructions Sé breve.', { tool: 'set_option', args: { setting: 'ai.instructions', value: 'Sé breve.' } }],
    ['/options reset voice.rate', { tool: 'set_option', args: { setting: 'voice.rate' } }],
    ['/options set voice.rate', { tool: 'app_info', args: { about: 'ajustes', text: 'voice.rate' } }],
    ['/skills off resumen', { tool: 'manage_skill', args: { action: 'pausar', name: 'resumen' } }],
    ['/plugins moltbot skills install @ana/x', { tool: 'agent_plugins', args: { agent: 'openclaw', kind: 'habilidad', action: 'instalar', name: '@ana/x' } }],
    ['/apps updates flatpak', { tool: 'manage_apps', args: { action: 'novedades', source: 'flatpak' } }], ['/apps search snap', { tool: 'manage_apps', args: { action: 'buscar', name: 'snap' } }],
    ['/apps', { tool: 'manage_apps', args: { action: 'listar' } }], ['/apps search editor de fotos', { tool: 'manage_apps', args: { action: 'buscar', name: 'editor de fotos' } }],
    ['/plugins claude', { tool: 'agent_plugins', args: { agent: 'claude', kind: 'plugin', action: 'listar' } }],
    ['/power sleep', { tool: 'power', args: { action: 'suspender' } }],
    ['/run', { ask: '¿Qué rutina ejecuto?', prefix: '/run ' }],
    ['/home/ana', null], ['/constructor', null],
  ])('%s', (said, order) => expect(parseSlash(said)).toEqual(order))
  it('los paneles también se llaman como en el idioma elegido', () => {
    setLanguage('en', 'en-GB')
    expect(parseSlash('/panel your data')).toEqual({ tool: 'open_panel', args: { panel: 'datos' } })
    expect(SLASH.new).not.toBe('')
  })
})

it('una habilidad llega al modelo al escribirla, y en la conversación queda lo escrito', async () => {
  const seen: any[] = []
  const server = createServer(async (req, res) => {
    let raw = ''
    for await (const c of req) raw += c
    seen.push(JSON.parse(raw))
    res.end(JSON.stringify({ message: { content: 'Hecho.' } }))
  })
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  const store = new Store(':memory:')
  const skills = new Skills(store, () => {})
  skills.save('', skill)
  const tools = new Toolbox([{ name: 'use_skill', description: '', group: 'habilidades', params: {}, say: () => '', run: () => '' }])
  const assistant = new Assistant({
    store, tools, settings: () => defaults, apps: () => [], skills: () => skills.all(), emit: () => {}, confirm: async () => true, log: () => {},
    brain: () => ({ kind: 'ollama', baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, model: 'm', local: true }),
  })
  expect((await assistant.handle('/resumen-semanal solo lo urgente')).text).toBe('Hecho.')
  expect(seen[0].messages.at(-1).content).toMatch(/Tres frases\.\n\nsolo lo urgente$/)
  await assistant.handle('gracias')
  expect(seen[1].messages[0].content).toContain('- resumen-semanal: Resume la semana')
  // What comes next still follows the skill, as it is now; the instructions go once, and only while it exists.
  expect(seen[1].messages[1].content).toMatch(/Tres frases\.\n\nsolo lo urgente$/)
  await assistant.handle('/resumen-semanal')
  expect(JSON.stringify(seen[2].messages).split('Tres frases.')).toHaveLength(2)
  skills.remove('resumen-semanal')
  await assistant.handle('gracias')
  expect(seen[3].messages[1].content).toBe('/resumen-semanal solo lo urgente')
  expect(await assistant.handle('/nada')).toMatchObject({ error: true, text: expect.stringContaining('/nada') })
  expect(seen).toHaveLength(4)
  server.close()
})
