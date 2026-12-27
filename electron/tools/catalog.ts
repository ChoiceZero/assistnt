import { FOLDER_ALIASES } from '../../shared/commands'
import { CATEGORIES, MODES, PANELS, type Category, type DeepPartial, type Mode, type PanelId, type Settings, type UiCommand } from '../../shared/types'
import { AGENTS, INFO, type Agents } from '../agents/agents'
import type { Store } from '../memory/store'
import { APPS, type WindowsController } from '../windows/controller'
import type { Tool } from './toolbox'

interface Deps {
  store: Store
  windows: WindowsController
  agents: Agents
  settings: () => Settings
  patch: (p: DeepPartial<Settings>) => void
  ui: (name: UiCommand, arg?: string) => Promise<string>
  memoryChanged: () => void
}

const GB = 1024 ** 3
const oneOf = (options: string[]) => ({ description: 'Una de las opciones', enum: options })
const query = (description: string) => ({ description, max: 200 })

export function catalog({ store, windows, agents, settings, patch, ui, memoryChanged }: Deps): Tool[] {
  const ACTIONS: Record<string, string> = { list: 'Consultando las ventanas abiertas', minimize: 'Minimizando', maximize: 'Maximizando', switch: 'Cambiando de ventana', close: 'Cerrando' }
  const cameraByVoice = () => {
    if (!settings().camera.voiceControl) throw new Error('El control de la cámara por órdenes está desactivado en los ajustes.')
  }
  const uiTool = (name: UiCommand, description: string, say: string, camera = true): Tool => ({
    name, description, group: 'interfaz', params: {}, say: () => say,
    run: () => {
      if (camera) cameraByVoice()
      return ui(name)
    },
  })
  const find = (text: string, category?: Category) => {
    const found = store.search(text).filter((m) => !category || m.category === category)
    if (!found.length) throw new Error(`No encuentro nada sobre «${text}» en la memoria.`)
    return found[0]
  }

  return [
    {
      name: 'open_app', description: 'Abre una aplicación autorizada del ordenador', group: 'escritorio',
      params: { name: { description: `Una de: ${Object.keys(APPS).join(', ')}, o una añadida por el usuario`, max: 80 } },
      say: (a) => `Abriendo ${a.name}`, run: (a) => windows.openApp(a.name),
    },
    {
      name: 'open_folder', description: 'Abre una carpeta del usuario en el explorador', group: 'escritorio',
      params: { name: query(`Nombre o ruta. Conocidas: ${[...new Set(Object.values(FOLDER_ALIASES))].join(', ')}`) },
      say: (a) => `Abriendo la carpeta ${a.name}`, run: (a) => windows.openFolder(a.name),
    },
    {
      name: 'open_file', description: 'Abre un archivo del usuario por nombre o ruta. No abre programas', group: 'escritorio',
      params: { name: query('Nombre o ruta del archivo') },
      say: (a) => `Abriendo ${a.name}`, run: (a) => windows.openFile(a.name),
    },
    {
      name: 'search_files', description: 'Busca archivos y carpetas del usuario por nombre', group: 'escritorio',
      params: { query: query('Parte del nombre') },
      say: (a) => `Buscando «${a.query}»`,
      run: async (a) => {
        const { found, partial } = await windows.search(a.query)
        const note = partial ? ' La búsqueda no ha llegado a todas las carpetas.' : ''
        if (!found.length) return `No he encontrado nada llamado «${a.query}».${note}`
        return `He encontrado ${found.length === 1 ? 'un resultado' : `${found.length} resultados`} para «${a.query}».${note}\n${found.join('\n')}`
      },
    },
    {
      name: 'create_folder', description: 'Crea una carpeta', group: 'escritorio',
      params: { name: query('Nombre de la carpeta'), parent: { description: 'Dónde crearla; por defecto, el escritorio', optional: true } },
      say: (a) => `Creando la carpeta ${a.name}`, run: (a) => windows.createFolder(a.name, a.parent),
    },
    {
      name: 'delete_file', description: 'Envía un archivo o carpeta del usuario a la papelera. Siempre pide confirmación', group: 'escritorio',
      params: { path: query('Ruta completa, obtenida con search_files') },
      say: (a) => `Enviando a la papelera ${a.path}`,
      confirm: async (a) => {
        a.path = await windows.locate(a.path)
        return `¿Envío a la papelera «${a.path}»?`
      },
      run: (a) => windows.trash(a.path),
    },
    {
      name: 'window', description: 'Gestiona ventanas: lista, minimiza, maximiza, cambia o cierra. Sin título actúa sobre la activa', group: 'escritorio',
      params: { action: oneOf(Object.keys(ACTIONS)), title: { description: 'Parte del título o del programa', optional: true } },
      say: (a) => (a.title ? `${ACTIONS[a.action]}: ${a.title}` : ACTIONS[a.action]),
      confirm: async (a) => {
        if (a.action !== 'close') return undefined
        const { id, title } = await windows.pin(a.title)
        a.title = id
        return `¿Cierro «${title}»? Podría haber cambios sin guardar.`
      },
      run: (a) => windows.window(a.action, a.title),
    },
    {
      name: 'system_info', description: 'Datos reales del ordenador: procesador, memoria, disco, tiempo encendido', group: 'información',
      params: {}, say: () => 'Consultando el sistema',
      run: async () => {
        const i = await windows.info()
        return `El procesador está al ${i.cpuLoad} por ciento, quedan ${(i.memFree / GB).toFixed(1)} de ${(i.memTotal / GB).toFixed(0)} gigas de memoria y ${(i.diskFree / GB).toFixed(0)} gigas libres en disco. No tengo sensor de temperatura.\n${i.os}\n${i.cpu}, ${i.cores} hilos\nGPU: ${i.gpu}\nEncendido hace ${Math.floor(i.uptime / 3600)} h ${Math.floor((i.uptime % 3600) / 60)} min`
      },
    },
    {
      name: 'datetime', description: 'Fecha y hora actuales', group: 'información', params: {}, say: () => 'Mirando la hora',
      run: () => `Son las ${new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })} del ${new Date().toLocaleDateString('es-ES', { dateStyle: 'full' })}.`,
    },

    {
      name: 'remember', description: 'Guarda un dato que el usuario quiere que recuerdes', group: 'memoria',
      params: { text: { description: 'El dato, en una frase completa', max: 1000 }, category: { ...oneOf(Object.keys(CATEGORIES).filter((c) => c !== 'tarea')), optional: true } },
      say: () => 'Guardando en la memoria',
      run: (a) => {
        store.save((a.category as Category) ?? 'personal', a.text)
        memoryChanged()
        return `Lo recordaré: ${a.text}`
      },
    },
    {
      name: 'recall', description: 'Consulta la memoria guardada', group: 'memoria',
      params: { query: { description: 'Qué buscar; vacío para ver lo último', optional: true } },
      say: () => 'Consultando la memoria',
      run: (a) => {
        const found = (a.query ? store.search(a.query, 10) : store.list()).slice(0, 10)
        if (!found.length) return a.query ? `No recuerdo nada sobre «${a.query}».` : 'Todavía no he guardado ningún recuerdo.'
        return found.map((m) => m.text).join('. ')
      },
    },
    {
      name: 'forget', description: 'Borra un recuerdo. Siempre pide confirmación', group: 'memoria',
      params: { query: query('Qué olvidar') },
      say: () => 'Buscando el recuerdo que quieres borrar',
      confirm: (a) => `¿Borro este recuerdo? «${find(a.query).text}»`,
      run: (a) => {
        const m = find(a.query)
        store.remove(m.id)
        memoryChanged()
        return `Olvidado: ${m.text}`
      },
    },
    {
      name: 'set_name', description: 'Cambia el nombre con el que llamas al usuario', group: 'memoria', params: { name: { description: 'Nombre', max: 60 } },
      say: () => 'Guardando tu nombre',
      run: (a) => {
        patch({ userName: a.name })
        return `De acuerdo, ${a.name}.`
      },
    },
    {
      name: 'task_add', description: 'Añade una tarea pendiente', group: 'memoria', params: { text: query('La tarea') }, say: () => 'Apuntando la tarea',
      run: (a) => {
        store.save('tarea', a.text)
        memoryChanged()
        return `Tarea apuntada: ${a.text}`
      },
    },
    {
      name: 'task_list', description: 'Lista las tareas pendientes', group: 'memoria', params: {}, say: () => 'Consultando las tareas',
      run: () => {
        const open = store.list('tarea').filter((t) => !t.done)
        return open.length ? `Tienes ${open.length === 1 ? 'una tarea pendiente' : `${open.length} tareas pendientes`}: ${open.map((t) => t.text).join('; ')}.` : 'No tienes tareas pendientes.'
      },
    },
    {
      name: 'task_done', description: 'Marca una tarea como completada', group: 'memoria', params: { text: query('La tarea') }, say: () => 'Completando la tarea',
      run: (a) => {
        const m = find(a.text, 'tarea')
        store.update(m.id, m.text, true)
        memoryChanged()
        return `Tarea completada: ${m.text}`
      },
    },

    uiTool('camera_on', 'Enciende la webcam y el reconocimiento de manos', 'Activando la cámara'),
    uiTool('camera_off', 'Apaga la webcam', 'Desactivando la cámara'),
    uiTool('camera_status', 'Estado de la cámara', 'Consultando la cámara', false),
    uiTool('hands_on', 'Activa el reconocimiento de manos', 'Activando el reconocimiento de manos'),
    uiTool('hands_off', 'Desactiva el reconocimiento de manos', 'Desactivando el reconocimiento de manos'),
    uiTool('describe_view', 'Describe las manos y gestos que detecta la cámara. No reconoce objetos ni personas', 'Mirando', false),
    {
      name: 'open_panel', description: 'Abre un panel de la interfaz', group: 'interfaz', params: { panel: oneOf(Object.keys(PANELS)) },
      say: (a) => `Abriendo el panel ${PANELS[a.panel as PanelId]}`, run: (a) => ui('open_panel', a.panel),
    },
    {
      name: 'close_panel', description: 'Cierra un panel, o el activo', group: 'interfaz', params: { panel: { ...oneOf(Object.keys(PANELS)), optional: true } },
      say: () => 'Cerrando el panel', run: (a) => ui('close_panel', a.panel),
    },
    {
      name: 'set_mode', description: 'Cambia el modo de funcionamiento', group: 'interfaz', params: { mode: oneOf(Object.keys(MODES)) },
      say: (a) => `Cambiando a modo ${MODES[a.mode as Mode]}`,
      run: (a) => {
        patch({ mode: a.mode as Mode })
        return ui('apply_mode', a.mode)
      },
    },

    {
      name: 'delegate_to_agent', description: 'Encarga una tarea larga o de programación a un agente externo instalado. Siempre pide confirmación', group: 'agentes',
      params: { agent: oneOf(Object.keys(AGENTS)), task: { description: 'Instrucciones completas', max: 8000 } },
      available: () => agents.any(),
      say: (a) => `Encargando la tarea a ${AGENTS[a.agent].label}`,
      confirm: (a) => `¿Envío esta tarea a ${AGENTS[a.agent].label}? «${a.task}»`,
      run: (a, signal) => agents.run(a.agent, a.task, signal),
    },
    {
      name: 'agent_info', description: 'Consulta Hermes u OpenClaw (Moltbot): estado, habilidades, tareas programadas o destinos', group: 'agentes',
      params: { agent: oneOf(Object.keys(INFO)), what: oneOf([...new Set(Object.values(INFO).flatMap((i) => Object.keys(i)))]) },
      available: () => Object.keys(INFO).some((id) => agents.installed(id)),
      say: (a) => `Consultando ${AGENTS[a.agent].label}`, run: (a, signal) => agents.info(a.agent, a.what, signal),
    },
    {
      name: 'send_message', description: 'Envía un mensaje por Telegram, WhatsApp, Discord, Slack, etc. a través de Hermes u OpenClaw (Moltbot). Siempre pide confirmación', group: 'agentes',
      params: {
        agent: oneOf(Object.keys(INFO)), channel: { description: 'telegram, whatsapp, discord, slack, signal...', max: 30 },
        target: { description: 'Destinatario en ese canal', max: 200, optional: true }, message: { description: 'Texto', max: 4000 },
      },
      available: () => Object.keys(INFO).some((id) => agents.installed(id)),
      say: (a) => `Enviando un mensaje por ${a.channel}`,
      confirm: (a) => `¿Envío este mensaje por ${a.channel}${a.target ? ` a ${a.target}` : ''}? «${a.message}»`,
      run: (a, signal) => agents.send(a.agent, a.channel, a.target, a.message, signal),
    },
  ]
}
