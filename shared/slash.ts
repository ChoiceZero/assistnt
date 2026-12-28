import { AGENT_ALIASES, type Command } from './commands'
import { SOURCES } from './host'
import { texts } from './i18n'
import { fold } from './text'
import { MODES, PANELS } from './types'

/** The orders that are typed with a «/», the same in every language and without any AI. Where they exist in jarvis-cli, they are called the same. */
export const SLASH = texts({
  help: 'Abre la ayuda',
  new: 'Empieza una conversación nueva',
  threads: 'Conversaciones anteriores. Con un texto, abre la que hable de eso',
  keep: 'Conserva esta conversación',
  panel: 'Abre un panel',
  mode: 'Cambia de modo',
  options: 'Enseña los ajustes que contienen un texto, o los cambia: set ajuste valor, reset ajuste',
  model: 'Cambia el modelo de IA',
  status: 'Qué está en marcha',
  update: 'Mira si hay una versión nueva',
  skills: 'Tus habilidades. Con on, off o remove y un nombre, la activa, la pausa o la borra',
  plugins: 'Los plugins de un agente: claude, claude install nombre, hermes skills...',
  apps: 'Los programas del ordenador: search, install, update o remove y un nombre, o updates',
  routines: 'Tus rutinas',
  run: 'Ejecuta una rutina',
  tasks: 'Tus tareas pendientes',
  power: 'Ordenador: lock, sleep, hibernate, signout, restart, shutdown o cancel',
  restart: 'Reinicia el servidor',
  stop: 'Para el servidor',
  quit: 'Cierra JARVIS',
})
export type SlashName = keyof typeof SLASH
/** These do little or nothing without something after them. */
export const MORE = new Set<string>(['panel', 'mode', 'options', 'model', 'plugins', 'run', 'power'])

const cmd = (tool: string, args: Record<string, string> = {}): Command => ({ tool, args })
/** By its identifier or by its name in the language of the interface. What is not known goes as it is: the tool says which ones there are. */
const pick = (table: Record<string, string>, said: string) => Object.keys(table).find((id) => [id, fold(table[id])].includes(fold(said))) ?? said
const POWER: Record<string, string> = { lock: 'bloquear', sleep: 'suspender', hibernate: 'hibernar', signout: 'cerrar sesion', restart: 'reiniciar', shutdown: 'apagar', cancel: 'cancelar' }
const PLUGIN: Record<string, string> = { list: 'listar', search: 'buscar', install: 'instalar', enable: 'activar', disable: 'desactivar', remove: 'quitar', source: 'origen' }
const APP: Record<string, string> = { list: 'listar', search: 'buscar', install: 'instalar', update: 'actualizar', remove: 'quitar', updates: 'novedades' }
const SKILL: Record<string, string> = { on: 'activar', off: 'pausar', remove: 'borrar' }

const ORDERS: Record<SlashName, (rest: string) => Command> = {
  help: () => cmd('open_panel', { panel: 'ayuda' }),
  new: () => cmd('new_thread'),
  threads: (rest) => (rest ? cmd('open_thread', { about: rest }) : cmd('list_threads')),
  keep: () => cmd('keep_thread'),
  panel: (rest) => (rest ? cmd('open_panel', { panel: pick(PANELS, rest) }) : { ask: '¿Qué panel abro?', prefix: '/panel ' }),
  mode: (rest) => (rest ? cmd('set_mode', { mode: pick(MODES, rest) }) : { ask: '¿A qué modo cambio?', prefix: '/mode ' }),
  options: (rest) => {
    const [, order, setting, value] = /^(set|reset)\s+(\S+)\s*([\s\S]*)$/i.exec(rest) ?? []
    if (!order) return cmd('app_info', rest ? { about: 'ajustes', text: rest } : { about: 'ajustes' })
    if (/^reset$/i.test(order)) return cmd('set_option', { setting })
    return value ? cmd('set_option', { setting, value }) : cmd('app_info', { about: 'ajustes', text: setting })
  },
  model: (rest) => (rest ? cmd('set_option', { setting: 'ai.model', value: rest }) : cmd('app_info', { about: 'estado' })),
  status: () => cmd('app_info', { about: 'estado' }),
  update: () => cmd('app_info', { about: 'versiones' }),
  skills: (rest) => {
    const [, order, name] = /^(on|off|remove)\s+(.+)$/i.exec(rest) ?? []
    return order ? cmd('manage_skill', { action: SKILL[order.toLowerCase()], name }) : cmd('manage_skill', { action: 'listar' })
  },
  plugins: (rest) => {
    if (!rest) return { ask: '¿De qué agente?', prefix: '/plugins ' }
    const [agent, ...words] = rest.split(/\s+/)
    const kind = /^skills?$/i.test(words[0] ?? '') ? (words.shift(), 'habilidad') : 'plugin'
    const [action = 'list', ...name] = words
    return cmd('agent_plugins', { agent: AGENT_ALIASES[fold(agent)] ?? agent, kind, action: PLUGIN[action.toLowerCase()] ?? action, ...(name.length ? { name: name.join(' ') } : {}) })
  },
  apps: (rest) => {
    const [action = 'list', ...words] = rest.split(/\s+/).filter(Boolean)
    const what = APP[action.toLowerCase()] ?? action
    const source = words.length > (what === 'novedades' ? 0 : 1) && SOURCES.includes(words[0].toLowerCase()) ? words.shift()!.toLowerCase() : ''
    return cmd('manage_apps', { action: what, ...(words.length ? { name: words.join(' ') } : {}), ...(source ? { source } : {}) })
  },
  routines: () => cmd('list_routines'),
  run: (rest) => (rest ? cmd('run_routine', { name: rest }) : { ask: '¿Qué rutina ejecuto?', prefix: '/run ' }),
  tasks: () => cmd('task_list'),
  power: (rest) => (rest ? cmd('power', { action: POWER[rest.toLowerCase()] ?? rest }) : { ask: '¿Qué hago con el ordenador?', prefix: '/power ' }),
  restart: () => cmd('server', { action: 'reiniciar' }),
  stop: () => cmd('server', { action: 'parar' }),
  quit: () => cmd('server', { action: 'cerrar' }),
}

/** «/word and the rest». A path like «/home/ana» is not one. */
export function splitSlash(input: string): { name: string; rest: string } | null {
  const m = /^\s*\/([a-z0-9-]+)(?:\s+([\s\S]*))?$/i.exec(input)
  return m && { name: m[1].toLowerCase(), rest: (m[2] ?? '').trim() }
}
export function parseSlash(input: string): Command | null {
  const said = splitSlash(input)
  return said && Object.hasOwn(ORDERS, said.name) ? ORDERS[said.name as SlashName](said.rest) : null
}
