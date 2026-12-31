import { locale, t, texts, tr } from '../../shared/i18n'
import { FOLDER_ALIASES } from '../../shared/commands'
import { CATEGORIES, MODES, PANELS, type AiStatus, type Category, type DeepPartial, type HostFunction, type Memory, type Mode, type Option, type PanelId, type Settings, type SpeechStatus, type PcScreen, type PhoneScreen, type Programs, type SystemInfo, type T3Thread, type Turn, type UiCommand, type Updates } from '../../shared/types'
import { AGENTS, APPS, EXTENDS, INFO, SOURCES, t3Status } from '../../shared/host'
import { APP } from '../../shared/app'
import { PROVIDERS } from '../../shared/providers'
import { cleanSkill, LIMITS, type Skill } from '../../shared/skills'
import { fold } from '../../shared/text'
import { cleanRoutine, describe, parseWhen, type RoutineDraft } from '../../shared/routines'
import { listOptions, setOption } from '../options'
import type { Routines } from '../routines'
import { brief, type Skills } from '../skills'
import type { Store } from '../memory/store'
import type { Threads } from '../threads'
import { drawImage, IMAGE_MODELS, readMail, searchWeb, type Mailbox } from './outside'
import type { Tool } from './toolbox'

interface Deps {
  store: Store
  threads: Threads
  skills: Skills
  aiStatus: () => Promise<AiStatus>
  speech: () => SpeechStatus
  /** Changes one setting, or with null returns it to its original value. */
  setOne: (path: string, value: string | null) => Option
  updates: () => Promise<Updates>
  /** Makes it the open conversation, also on screen. With 0, a new one. */
  openThread: (id: number) => void
  /** Runs something on the user's computer, through the desktop application. */
  onHost: (fn: HostFunction, args?: Record<string, string>) => Promise<string>
  /** Agents found on that computer. */
  installed: () => string[]
  /** Programs the user has added to the authorised ones. */
  authorised: () => string[]
  /** Undefined while the user has not set each one up. */
  phone: () => boolean
  search: () => string | undefined
  mailbox: () => Mailbox | undefined
  painter: () => { provider: keyof typeof IMAGE_MODELS; baseUrl: string; key: string; model: string } | undefined
  routines: () => Routines
  settings: () => Settings
  patch: (p: DeepPartial<Settings>) => void
  ui: (name: UiCommand, arg?: string) => Promise<string>
  memoryChanged: () => void
}

const GB = 1024 ** 3
const oneOf = (options: string[]) => ({ description: 'Una de las opciones', enum: options })
const NO_PHONE = 'Para manejar un teléfono Android falta adb en el ordenador. El panel Teléfono explica cómo ponerlo.'
const PHONE_ACTIONS = ['abrir', 'tocar', 'escribir', 'deslizar arriba', 'deslizar abajo', 'deslizar izquierda', 'deslizar derecha', 'atras', 'inicio']
const PC_ACTIONS: Record<string, string> = texts({ pulsar: 'Pulso', 'doble clic': 'Hago doble clic en', 'clic derecho': 'Hago clic derecho en', escribir: 'Escribo', tecla: 'Pulso las teclas', subir: 'Subo por la página', bajar: 'Bajo por la página' })
const KINDS: Record<string, string> = texts({ botón: 'botón', campo: 'campo', casilla: 'casilla', enlace: 'enlace', menú: 'menú', pestaña: 'pestaña', elemento: 'elemento', texto: 'texto' })
const POWER: Record<string, string> = texts({ bloquear: 'Bloqueando el ordenador', suspender: 'Suspendiendo el ordenador', hibernar: 'Hibernando el ordenador', 'cerrar sesion': 'Cerrando tu sesión', reiniciar: 'Reiniciando el ordenador', apagar: 'Apagando el ordenador', cancelar: 'Cancelando el apagado' })
const POWER_ASKS: Record<string, string> = texts({ 'cerrar sesion': '¿Cierro tu sesión?', reiniciar: '¿Reinicio el ordenador?', apagar: '¿Apago el ordenador?' })
const SERVER: Record<string, string> = texts({ reiniciar: 'Reiniciando el servidor', parar: 'Parando el servidor', cerrar: 'Cerrando JARVIS', 'cerrar todo': 'Cerrando JARVIS y parando el servidor' })
const SERVER_ASKS: Record<string, string> = texts({
  reiniciar: '¿Reinicio el servidor? Se cortará lo que esté haciendo y se olvidarán las conversaciones que no conserves.',
  parar: '¿Paro el servidor? Dejaré de oírte y de ejecutar rutinas hasta que lo arranques.',
  cerrar: '¿Cierro JARVIS?', 'cerrar todo': '¿Cierro JARVIS y paro el servidor? Las rutinas no se ejecutarán.',
})
const query = (description: string) => ({ description, max: 200 })

/** Who watches JARVIS, where what is said goes, whether it is all kept and what turns the camera on: only a person changes that, in the panels or in a terminal. */
const BY_HAND = /^(?:supervision\.|ai\.(?:provider|baseUrl|headroomUrl|keepThreads)|voice\.engine|images\.provider|email\.server|camera\.voiceControl)/
const EXTEND: Record<string, string> = texts({ listar: 'Consulto', buscar: 'Busco', instalar: 'Instalo', activar: 'Dejo activo', desactivar: 'Desactivo', quitar: 'Quito', origen: 'Añado como origen de plugins' })
const EXTENSION: Record<string, string> = texts({ plugin: 'el plugin', habilidad: 'la habilidad' })
const APP_ACTIONS: Record<string, string> = texts({ listar: 'Consulto los programas', buscar: 'Busco', instalar: 'Instalo', actualizar: 'Actualizo', quitar: 'Quito', novedades: 'Busco actualizaciones' })

export function catalog({ skills, aiStatus, speech, setOne, updates, store, threads, openThread, onHost, installed, authorised, phone, search, mailbox, painter, routines, settings, patch, ui, memoryChanged }: Deps): Tool[] {
  const ACTIONS: Record<string, string> = texts({ list: 'Consultando las ventanas abiertas', minimize: 'Minimizando', maximize: 'Maximizando', switch: 'Cambiando de ventana', close: 'Cerrando' })
  const cameraByVoice = () => {
    if (!settings().camera.voiceControl) throw new Error(t`El control de la cámara por órdenes está desactivado en los ajustes.`)
  }
  const uiTool = (name: UiCommand, description: string, say: string, camera = true): Tool => ({
    name, description, group: 'interfaz', params: {}, say: () => tr(say),
    run: () => {
      if (camera) cameraByVoice()
      return ui(name)
    },
  })
  const found = (m: Memory | undefined, text: string): Memory => {
    if (!m) throw new Error(t`No encuentro nada sobre «${text}» en la memoria.`)
    return m
  }
  const draft = (a: Record<string, string>): RoutineDraft => {
    const steps = a.steps.split(/[\n;]/).map((s) => s.trim()).filter(Boolean)
    const name = a.name ?? (steps[0] ?? '').replace(/^di /i, '').slice(0, 60)
    return cleanRoutine({ name, steps, trigger: parseWhen(a.when ?? '') }) // what is asked is what is saved
  }
  /** The memory shown in each confirmation, so that is the one deleted. */
  const chosen = new WeakMap<object, Memory>()
  /** The setting that is meant, by its path or its name. */
  const option = (said: string): Option => {
    const all = listOptions(settings(), speech())
    const found = all.find((o) => fold(o.path) === fold(said)) ?? all.find((o) => [fold(o.label), fold(tr(o.label))].includes(fold(said)))
    if (!found) throw new Error(t`No existe la opción «${said}».`)
    return found
  }
  /** What will be saved: what is not said stays as it was. */
  const taught = (a: Record<string, string>): { old: string; skill: Skill } => {
    const now = skills.all().find((s) => s.name === fold(a.name).replace(/[\s_]+/g, '-'))
    return { old: now?.name ?? '', skill: cleanSkill({ name: a.name, description: a.description ?? now?.description ?? '', body: a.instructions ?? now?.body ?? '', enabled: now?.enabled }) }
  }
  /** The one shown in each confirmation, so that is the one saved. */
  const lesson = new WeakMap<object, { old: string; skill: Skill }>()
  /** The programs somebody was asked about. Only these are opened without being authorised. */
  const allowed = new WeakSet<object>()
  const programs = async () => (JSON.parse(await onHost('apps_list')) as Programs).apps
  const hasT3 = () => installed().includes('t3')
  /** The same for the thread of T3 Code. */
  const picked = new WeakMap<object, T3Thread>()
  const t3Thread = async (title: string): Promise<T3Thread> => {
    const all = JSON.parse(await onHost('t3_list')) as T3Thread[]
    const same = all.filter((x) => fold(x.title) === fold(title))
    const found = same.length ? same : all.filter((x) => fold(x.title).includes(fold(title)))
    if (!found.length) throw new Error(t`No encuentro ningún hilo de T3 Code con «${title}».`)
    if (found.length > 1) throw new Error(`${t`Hay ${found.length} hilos de T3 Code con «${title}». Dime cuál.`}\n${found.map((x) => x.title).join('\n')}`)
    return found[0]
  }

  return [
    {
      name: 'open_app', description: 'Abre un programa del ordenador', group: 'escritorio',
      params: { name: { description: `Una de: ${APPS.join(', ')}, o el nombre de un programa instalado`, max: 200 } },
      say: (a) => t`Abriendo ${a.name}`,
      confirm: async (a) => {
        if ([...APPS, ...authorised()].some((name) => fold(name) === fold(a.name))) return undefined
        const all = await programs()
        const same = all.filter((name) => fold(name) === fold(a.name))
        const found = same.length ? same : all.filter((name) => fold(name).includes(fold(a.name)))
        if (!found.length) throw new Error(t`No encuentro ningún programa que se llame «${a.name}» en este ordenador. Puedes añadirlo en Configuración.`)
        if (found.length > 1) throw new Error(`${t`Hay ${found.length} programas con «${a.name}». Dime cuál.`}\n${found.slice(0, 20).join('\n')}`)
        a.name = found[0]
        allowed.add(a)
        return t`¿Abro «${a.name}»? No está en tu lista de programas autorizados.`
      },
      run: (a) => onHost(allowed.has(a) ? 'open_program' : 'open_app', a),
    },
    {
      name: 'manage_apps', description: 'Gestiona los programas del ordenador: lista los instalados, busca otros, los instala, actualiza o quita, o dice cuáles tienen una versión nueva. Para instalar, actualizar o quitar hace falta el identificador exacto que da «buscar». El permiso lo pide JARVIS, no tú', group: 'escritorio',
      params: {
        action: oneOf(Object.keys(APP_ACTIONS)), name: { description: 'Texto que buscar o, para lo demás, el identificador', max: 200, optional: true },
        source: { ...oneOf(SOURCES), optional: true },
      },
      say: (a) => (a.name ? `${APP_ACTIONS[a.action]} «${a.name}»` : APP_ACTIONS[a.action]),
      confirm: (a) => {
        if (['listar', 'novedades'].includes(a.action)) return undefined
        if (!a.name) throw new Error(t`Falta «name».`)
        if (a.action === 'buscar') return undefined
        const question = t`¿${APP_ACTIONS[a.action]} «${a.name}»${a.source ? ` (${a.source})` : ''}?`
        return a.action === 'instalar' ? `${question} ${t`Aceptas las condiciones de su autor, y funcionará con tus permisos.`}` : question
      },
      run: async (a) => {
        if (a.action !== 'listar') return onHost('apps_manage', a)
        const all = (await programs()).filter((name) => fold(name).includes(fold(a.name ?? '')))
        return all.length ? `${all.length === 1 ? t`Hay un programa instalado.` : t`Hay ${all.length} programas instalados.`}\n${all.join('\n')}` : t`No encuentro ningún programa instalado.`
      },
    },
    {
      name: 'open_folder', description: 'Abre una carpeta del usuario en el explorador', group: 'escritorio',
      params: { name: query(`Nombre o ruta. Conocidas: ${[...new Set(Object.values(FOLDER_ALIASES))].join(', ')}`) },
      say: (a) => t`Abriendo la carpeta ${a.name}`, run: (a) => onHost('open_folder', a),
    },
    {
      name: 'open_file', description: 'Abre un archivo del usuario por nombre o ruta. No abre programas', group: 'escritorio',
      params: { name: query('Nombre o ruta del archivo') },
      say: (a) => t`Abriendo ${a.name}`, run: (a) => onHost('open_file', a),
    },
    {
      name: 'search_files', description: 'Busca archivos y carpetas del usuario por nombre', group: 'escritorio',
      params: { query: query('Parte del nombre') },
      say: (a) => t`Buscando «${a.query}»`,
      run: async (a) => {
        const { found, partial } = JSON.parse(await onHost('search_files', a)) as { found: string[]; partial: boolean }
        const note = partial ? ` ${t`La búsqueda no ha llegado a todas las carpetas.`}` : ''
        if (!found.length) return t`No he encontrado nada llamado «${a.query}».` + note
        return `${found.length === 1 ? t`He encontrado un resultado para «${a.query}».` : t`He encontrado ${found.length} resultados para «${a.query}».`}${note}\n${found.join('\n')}`
      },
    },
    {
      name: 'create_folder', description: 'Crea una carpeta', group: 'escritorio',
      params: { name: query('Nombre de la carpeta'), parent: { description: 'Dónde crearla; por defecto, el escritorio', optional: true } },
      say: (a) => t`Creando la carpeta ${a.name}`, run: (a) => onHost('create_folder', a),
    },
    {
      name: 'delete_file', description: 'Envía un archivo o carpeta del usuario a la papelera. El permiso lo pide JARVIS, no tú', group: 'escritorio',
      params: { path: query('Ruta completa, obtenida con search_files') },
      say: (a) => t`Enviando a la papelera ${a.path}`,
      confirm: async (a) => {
        a.path = await onHost('locate', a)
        return t`¿Envío a la papelera «${a.path}»?`
      },
      run: (a) => onHost('trash', a),
    },
    {
      name: 'window', description: 'Gestiona ventanas: lista, minimiza, maximiza, cambia o cierra. Sin título actúa sobre la activa', group: 'escritorio',
      params: { action: oneOf(Object.keys(ACTIONS)), title: { description: 'Parte del título o del programa', optional: true } },
      say: (a) => (a.title ? `${ACTIONS[a.action]}: ${a.title}` : ACTIONS[a.action]),
      confirm: async (a) => {
        if (a.action !== 'close') return undefined
        const { id, title } = JSON.parse(await onHost('window_find', a)) as { id: string; title: string }
        a.title = id
        return t`¿Cierro «${title}»? Podría haber cambios sin guardar.`
      },
      run: (a) => onHost('window', a),
    },
    {
      name: 'pc_look', description: 'Lee lo que muestra una ventana del ordenador: botones, campos, enlaces y textos', group: 'escritorio',
      params: { window: { description: 'Parte del título o del programa. Vacío: la de delante', optional: true } },
      say: () => t`Mirando la pantalla`,
      run: async (a) => {
        const { title, elements } = JSON.parse(await onHost('pc_look', a)) as PcScreen
        if (!elements.length) return t`«${title}» no muestra nada que pueda leer.`
        return `${t`En «${title}» hay ${elements.length} elementos.`}\n${elements.slice(0, 100).map((e) => `${e.label} (${KINDS[e.kind]})`).join('\n')}`
      },
    },
    {
      name: 'pc_act', description: 'Maneja una ventana del ordenador con el ratón y el teclado. Usa antes pc_look para saber qué hay. Para escribir, pulsa primero el campo', group: 'escritorio',
      params: {
        action: oneOf(Object.keys(PC_ACTIONS)),
        target: { description: 'Nombre de lo que pulsar («Archivo > Guardar» para un menú), texto que escribir o teclas («ctrl+s»)', max: 2000, optional: true },
        window: { description: 'Parte del título o del programa. Vacío: la de delante', optional: true },
      },
      say: (a) => `${PC_ACTIONS[a.action]}${a.target ? ` «${a.target}»` : ''}`,
      // Settles on one window even when nobody is asked: answering brings another one to the front.
      confirm: async (a) => {
        const scroll = a.action === 'subir' || a.action === 'bajar'
        if (!scroll && !a.target) throw new Error(t`Falta «target».`)
        const { id, title } = JSON.parse(await onHost('pc_find', a.window ? { title: a.window } : {})) as { id: string; title: string }
        a.window = id
        // As pc_look shows it.
        if (/pulsar|clic/.test(a.action)) a.target = Object.values(KINDS).reduce((name, kind) => (name.endsWith(` (${kind})`) ? name.slice(0, -kind.length - 3) : name), a.target)
        // A click can buy something or send a message, and JARVIS cannot tell.
        return scroll ? undefined : t`¿${PC_ACTIONS[a.action]} «${a.target}», en la ventana «${title}»?`
      },
      run: (a) => onHost('pc_act', a),
    },
    {
      name: 'power', description: 'Bloquea, suspende, hiberna, reinicia o apaga el ordenador, o cierra la sesión. «cancelar» lo evita mientras no haya pasado. El permiso lo pide JARVIS, no tú', group: 'escritorio',
      params: { action: oneOf(Object.keys(POWER)) },
      say: (a) => POWER[a.action],
      confirm: (a) => (a.action in POWER_ASKS ? `${POWER_ASKS[a.action]} ${t`Lo que no hayas guardado se puede perder.`}` : undefined),
      run: (a) => onHost('power', a),
    },
    {
      name: 'server', description: 'Reinicia o para el servidor de JARVIS, o cierra JARVIS: «cerrar» deja el servidor en marcha y «cerrar todo» lo para también. El permiso lo pide JARVIS, no tú', group: 'interfaz',
      params: { action: oneOf(Object.keys(SERVER)) },
      say: (a) => SERVER[a.action], confirm: (a) => SERVER_ASKS[a.action], run: (a) => ui('server', a.action),
    },
    {
      name: 'app_info', description: 'Consulta el propio JARVIS: su estado y su modelo de IA, sus ajustes con sus valores, o si hay una versión nueva', group: 'interfaz',
      params: { about: oneOf(['estado', 'ajustes', 'versiones']), text: { description: 'Con «ajustes», parte del nombre del ajuste', optional: true } },
      say: () => t`Consultando JARVIS`,
      run: async (a) => {
        if (a.about === 'versiones') {
          const { newer } = await updates()
          return newer ? t`Hay una versión nueva, la ${newer}. Tienes la ${APP.version}. El panel Acerca de dice qué trae, y se instala con «jarvis-cli update».` : t`Tienes la última versión, la ${APP.version}.`
        }
        if (a.about === 'estado') {
          const ai = await aiStatus()
          const { stt, tts } = speech()
          return [`JARVIS ${APP.version}`, `${t`Inteligencia`}: ${PROVIDERS[ai.provider].label}, ${ai.model || t`sin modelo`}. ${ai.detail}`, ...(ai.models.length ? [`${t`Modelos`}: ${ai.models.slice(0, 20).join(', ')}`] : []),
            `${t`Oído`}: ${stt ? t`Listo` : t`Falta Whisper`}`, `${t`Voz`}: ${settings().voice.engine === 'elevenlabs' ? 'ElevenLabs' : tts ? t`Lista` : t`Falta Piper`}`].join('\n')
        }
        const wanted = fold(a.text ?? '')
        const found = listOptions(settings(), speech()).filter((o) => [o.path, tr(o.group), tr(o.label)].some((x) => fold(x).includes(wanted)))
        if (!found.length) return t`No hay ningún ajuste con «${a.text}».`
        return `${found.length === 1 ? t`Hay un ajuste.` : t`Hay ${found.length} ajustes.`}\n${found.map((o) => `${tr(o.label)}: ${o.value} (${o.path})`).join('\n')}`
      },
    },
    {
      name: 'set_option', description: 'Cambia un ajuste de JARVIS, como la voz, el aspecto o el modelo de IA. Usa antes app_info para saber cómo se llama. El permiso lo pide JARVIS, no tú', group: 'interfaz',
      params: { setting: query('El ajuste, como «voice.rate»'), value: { description: 'El valor nuevo. Vacío: el de fábrica', max: 4000, optional: true } },
      say: (a) => t`Cambiando el ajuste ${a.setting}`,
      confirm: (a) => {
        const o = option(a.setting)
        if (BY_HAND.test(o.path)) throw new Error(t`Ese ajuste solo se cambia a mano, en los paneles.`)
        a.setting = o.path
        if (o.path === 'ai.model') a.engine = settings().ai.provider // each one has its own model
        setOption(settings(), speech(), o.path, a.value ?? null) // what is not valid is said before asking
        return a.value ? t`¿Cambio «${tr(o.label)}» de «${o.value}» a «${a.value}»?` : t`¿Devuelvo «${tr(o.label)}» a su valor de fábrica?`
      },
      run: (a) => {
        if (a.engine && a.engine !== settings().ai.provider) throw new Error(t`El motor de IA ha cambiado mientras preguntaba. No he tocado el modelo.`)
        const o = setOne(a.setting, a.value ?? null)
        return t`Ajuste cambiado. ${tr(o.label)}: ${o.value}`
      },
    },
    {
      name: 'system_info', description: 'Datos reales del ordenador: procesador, memoria, disco, tiempo encendido', group: 'información',
      params: {}, say: () => t`Consultando el sistema`,
      run: async () => {
        const i = JSON.parse(await onHost('system_info')) as SystemInfo
        return `${t`El procesador está al ${i.cpuLoad} por ciento, quedan ${(i.memFree / GB).toFixed(1)} de ${(i.memTotal / GB).toFixed(0)} gigas de memoria y ${(i.diskFree / GB).toFixed(0)} gigas libres en disco. No tengo sensor de temperatura.`}\n${i.os}\n${t`${i.cpu}, ${i.cores} hilos`}\nGPU: ${i.gpu}\n${t`Encendido hace ${Math.floor(i.uptime / 3600)} h ${Math.floor((i.uptime % 3600) / 60)} min`}`
      },
    },
    {
      name: 'datetime', description: 'Fecha y hora actuales', group: 'información', params: {}, say: () => t`Mirando la hora`,
      run: () => t`Son las ${new Date().toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })} del ${new Date().toLocaleDateString(locale(), { dateStyle: 'full' })}.`,
    },

    {
      name: 'remember', description: 'Guarda un dato que el usuario quiere que recuerdes', group: 'memoria',
      params: { text: { description: 'El dato, en una frase completa', max: 1000 }, category: { ...oneOf(Object.keys(CATEGORIES).filter((c) => c !== 'tarea')), optional: true } },
      say: () => t`Guardando en la memoria`,
      run: (a) => {
        store.save((a.category as Category) ?? 'personal', a.text)
        memoryChanged()
        return t`Lo recordaré: ${a.text}`
      },
    },
    {
      name: 'recall', description: 'Consulta la memoria guardada', group: 'memoria',
      params: { query: { description: 'Qué buscar; vacío para ver lo último', optional: true } },
      say: () => t`Consultando la memoria`,
      run: (a) => {
        const found = (a.query ? store.search(a.query, 10) : store.list()).slice(0, 10)
        if (!found.length) return a.query ? t`No recuerdo nada sobre «${a.query}».` : t`Todavía no he guardado ningún recuerdo.`
        return found.map((m) => m.text).join('. ')
      },
    },
    {
      name: 'forget', description: 'Borra un recuerdo. El permiso lo pide JARVIS, no tú', group: 'memoria',
      params: { query: query('Qué olvidar') },
      say: () => t`Buscando el recuerdo que quieres borrar`,
      confirm: (a) => {
        const m = found(store.search(a.query)[0], a.query)
        chosen.set(a, m)
        return t`¿Borro este recuerdo? «${m.text}»`
      },
      run: (a) => {
        const m = chosen.get(a)
        if (!m || !store.list(m.category).some((x) => x.id === m.id && x.text === m.text)) throw new Error(t`Ese recuerdo ha cambiado mientras tanto. No he borrado nada.`)
        store.remove(m.id)
        memoryChanged()
        return t`Olvidado: ${m.text}`
      },
    },
    {
      name: 'set_name', description: 'Cambia el nombre con el que llamas al usuario', group: 'memoria', params: { name: { description: 'Nombre', max: 60 } },
      say: () => t`Guardando tu nombre`,
      run: (a) => {
        patch({ userName: a.name })
        return t`De acuerdo, ${a.name}.`
      },
    },
    {
      name: 'task_add', description: 'Añade una tarea pendiente', group: 'memoria', params: { text: query('La tarea') }, say: () => t`Apuntando la tarea`,
      run: (a) => {
        store.save('tarea', a.text)
        memoryChanged()
        return t`Tarea apuntada: ${a.text}`
      },
    },
    {
      name: 'task_list', description: 'Lista las tareas pendientes', group: 'memoria', params: {}, say: () => t`Consultando las tareas`,
      run: () => {
        const open = store.list('tarea').filter((task) => !task.done)
        return open.length ? `${open.length === 1 ? t`Tienes una tarea pendiente:` : t`Tienes ${open.length} tareas pendientes:`} ${open.map((task) => task.text).join('; ')}.` : t`No tienes tareas pendientes.`
      },
    },
    {
      name: 'task_done', description: 'Marca una tarea como completada', group: 'memoria', params: { text: query('La tarea') }, say: () => t`Completando la tarea`,
      run: (a) => {
        // Nobody is asked, so one that is only similar will not do.
        const m = found(store.search(a.text, 50, true).find((m) => m.category === 'tarea' && !m.done), a.text)
        store.update(m.id, m.text, true)
        memoryChanged()
        return t`Tarea completada: ${m.text}`
      },
    },

    {
      name: 'web_search', description: 'Busca en Internet información actual. Devuelve títulos, resúmenes y direcciones', group: 'información',
      params: { query: query('Qué buscar') }, available: () => !!search(), missing: 'El buscador no está en marcha.',
      say: (a) => t`Buscando en Internet «${a.query}»`, run: (a, signal) => searchWeb(search()!, a.query, signal, settings().search),
    },
    {
      name: 'read_email', description: 'Lee la bandeja de entrada del correo. No envía ni borra nada', group: 'información',
      params: { which: oneOf(['nuevos', 'ultimos']), about: { description: 'Remitente o parte del asunto', optional: true } },
      available: () => !!mailbox(), missing: 'Todavía no tengo acceso a tu correo. Añádelo en el panel Conexiones.',
      say: () => t`Mirando el correo`, run: (a) => readMail(mailbox()!, a.which === 'nuevos', a.about, settings().email.count),
    },
    {
      name: 'create_image', description: 'Crea una imagen a partir de una descripción y la guarda en la carpeta Imágenes', group: 'información',
      params: { prompt: { description: 'Descripción completa de la imagen', max: 4000 } },
      available: () => !!painter(), missing: 'Para crear imágenes elige un proveedor y guarda su clave en el panel Conexiones.',
      say: () => t`Creando la imagen`,
      run: async (a, signal) => {
        const p = painter()!
        const path = await onHost('save_image', { data: await drawImage(p.provider, p.baseUrl, p.key, p.model, a.prompt, signal) })
        return `${t`Imagen creada.`}\n${path}`
      },
    },

    {
      name: 'phone_look', description: 'Mira la pantalla del teléfono Android conectado y dice qué textos y botones hay', group: 'teléfono', params: {},
      available: phone, missing: NO_PHONE, say: () => t`Mirando el teléfono`,
      run: async () => {
        const { elements } = JSON.parse(await onHost('phone_look')) as Pick<PhoneScreen, 'elements'>
        const labels = [...new Set(elements.map((e) => e.label))]
        return labels.length ? `${t`En la pantalla del teléfono hay ${labels.length} elementos.`}\n${labels.slice(0, 80).join('\n')}` : t`La pantalla del teléfono no muestra ningún texto que pueda leer.`
      },
    },
    {
      name: 'phone_act', description: 'Maneja el teléfono Android: abre aplicaciones, toca un botón por su texto, escribe, desliza, vuelve atrás. Usa antes phone_look para saber qué hay', group: 'teléfono',
      params: { action: oneOf(PHONE_ACTIONS), target: { description: 'Aplicación que abrir, texto del botón que tocar o texto que escribir', max: 500, optional: true } },
      available: phone, missing: NO_PHONE, say: (a) => `${t`Teléfono`}: ${tr(a.action)}${a.target ? ` «${a.target}»` : ''}`,
      // A tap can buy something or send a message, and JARVIS cannot tell.
      confirm: (a) => (a.action === 'tocar' ? t`¿Toco «${a.target ?? ''}» en el teléfono?` : a.action === 'escribir' ? t`¿Escribo en el teléfono «${a.target ?? ''}»?` : undefined),
      run: (a) => {
        if (['abrir', 'tocar', 'escribir'].includes(a.action) && !a.target) throw new Error(t`Falta «target».`)
        return onHost('phone_act', a)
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
      say: (a) => t`Abriendo el panel ${PANELS[a.panel as PanelId]}`, run: (a) => ui('open_panel', a.panel),
    },
    {
      name: 'close_panel', description: 'Cierra un panel, o el activo', group: 'interfaz', params: { panel: { ...oneOf(Object.keys(PANELS)), optional: true } },
      say: () => t`Cerrando el panel`, run: (a) => ui('close_panel', a.panel),
    },
    uiTool('close_panels', 'Cierra todos los paneles y deja solo el holograma', 'Despejando la pantalla', false),
    {
      name: 'set_mode', description: 'Cambia el modo de funcionamiento', group: 'interfaz', params: { mode: oneOf(Object.keys(MODES)) },
      say: (a) => t`Cambiando a modo ${MODES[a.mode as Mode]}`,
      run: (a) => {
        if (a.mode === 'vision' || a.mode === 'holografico') cameraByVoice() // they turn it on
        patch({ mode: a.mode as Mode })
        return ui('apply_mode', a.mode)
      },
    },

    {
      name: 'run_routine', description: 'Ejecuta una rutina guardada', group: 'rutinas', params: { name: query('Nombre de la rutina') },
      say: (a) => t`Iniciando la rutina ${a.name}`,
      run: (a) => {
        const r = routines().find(a.name)
        routines().run(r.id)
        return t`En marcha: ${r.name}.`
      },
    },
    {
      name: 'list_routines', description: 'Lista las rutinas y cuándo se ejecutan', group: 'rutinas', params: {}, say: () => t`Consultando las rutinas`,
      run: () => {
        const all = routines().all()
        return all.length ? `${all.length === 1 ? t`Tienes una rutina.` : t`Tienes ${all.length} rutinas.`}\n${all.map((r) => `${r.name}: ${describe(r.trigger)}${r.enabled ? '' : ` (${t`pausada`})`}`).join('\n')}` : t`No tienes ninguna rutina. Puedes crearlas en el panel Rutinas.`
      },
    },
    {
      name: 'create_routine', description: 'Guarda una rutina: órdenes que se ejecutan más tarde o de forma repetida. Úsala solo si el usuario lo pide', group: 'rutinas',
      params: {
        steps: { description: 'Órdenes en español, separadas por punto y coma. «di ...» lee un texto', max: 2000 },
        when: { description: '«08:30 diario», «22:00 lunes y jueves», «17:00» para una sola vez, «cada 30 minutos» o «al arrancar». Vacío: a mano', max: 100, optional: true },
        name: { description: 'Nombre corto', max: 60, optional: true },
      },
      say: () => t`Preparando la rutina`,
      confirm: (a) => {
        const r = draft(a)
        return `${t`¿Guardo esta rutina?`} ${describe(r.trigger)}: «${r.steps.join('»; «')}»`
      },
      run: (a) => {
        const r = routines().save(0, draft(a))
        return `${t`Rutina guardada.`} ${describe(r.trigger)}: ${r.steps.join('; ')}.`
      },
    },
    {
      name: 'switch_routine', description: 'Pausa o reactiva una rutina', group: 'rutinas', params: { name: query('Nombre de la rutina'), state: oneOf(['activa', 'pausada']) },
      say: (a) => t`Rutina ${a.name}: ${tr(a.state)}`,
      run: (a) => {
        const r = routines().find(a.name)
        routines().save(r.id, { ...r, enabled: a.state === 'activa' })
        return t`La rutina ${r.name} está ${tr(a.state)}.`
      },
    },

    {
      name: 'delegate_to_agent', description: 'Encarga una tarea larga o de programación a un agente externo instalado. El permiso lo pide JARVIS, no tú', group: 'agentes',
      params: { agent: oneOf(Object.keys(AGENTS)), task: { description: 'Instrucciones completas', max: 8000 } },
      available: () => installed().length > 0,
      say: (a) => t`Encargando la tarea a ${AGENTS[a.agent].label}`,
      confirm: (a) => t`¿Envío esta tarea a ${AGENTS[a.agent].label}? «${a.task}»`,
      run: (a) => onHost('agent_run', a),
    },
    {
      name: 'agent_info', description: 'Consulta Hermes u OpenClaw (Moltbot): estado, habilidades, tareas programadas o destinos', group: 'agentes',
      params: { agent: oneOf(Object.keys(INFO)), what: oneOf([...new Set(Object.values(INFO).flat())]) },
      available: () => Object.keys(INFO).some((id) => installed().includes(id)),
      say: (a) => t`Consultando ${AGENTS[a.agent].label}`, run: (a) => onHost('agent_info', a),
    },
    {
      name: 'agent_plugins', description: 'Gestiona los plugins y las habilidades de los agentes instalados, como Claude Code o Codex: lista, busca, instala, activa, desactiva, quita o añade un origen. Las de JARVIS van con manage_skill. El permiso lo pide JARVIS, no tú', group: 'habilidades',
      params: {
        agent: oneOf(EXTENDS), action: oneOf(Object.keys(EXTEND)), kind: { ...oneOf(['plugin', 'habilidad']), optional: true },
        name: { description: 'Nombre, «plugin@origen», «usuario/repositorio» o dirección', max: 200, optional: true },
      },
      available: () => EXTENDS.some((id) => installed().includes(id)), missing: 'Para esto hace falta un agente con plugins, como Claude Code o Codex. El panel Agentes dice cuáles hay.',
      say: (a) => `${EXTEND[a.action]}${a.name ? ` «${a.name}»` : ''}: ${AGENTS[a.agent].label}`,
      confirm: (a) => {
        if (a.action === 'listar' || a.action === 'buscar') return undefined
        if (!a.name) throw new Error(t`Falta «name».`)
        const question = a.action === 'origen' ? t`¿${EXTEND[a.action]} «${a.name}» en ${AGENTS[a.agent].label}?` : t`¿${EXTEND[a.action]} ${EXTENSION[a.kind || 'plugin']} «${a.name}» en ${AGENTS[a.agent].label}?`
        return a.action === 'desactivar' || a.action === 'quitar' ? question : `${question} ${t`Es código de otra persona que funcionará con tus permisos. Hazlo solo si te fías de su origen.`}`
      },
      run: (a) => onHost('agent_extend', { kind: 'plugin', ...a }),
    },
    {
      name: 'use_skill', description: 'Lee las instrucciones de una habilidad del usuario, para seguirlas', group: 'habilidades', params: { name: query('Nombre de la habilidad') },
      available: () => skills.all().some((s) => s.enabled),
      say: (a) => t`Usando la habilidad ${a.name}`,
      run: (a) => {
        const s = skills.find(a.name)
        if (!s.enabled) throw new Error(t`La habilidad «${s.name}» está pausada.`)
        return brief(s, settings().ai.contextTokens)
      },
    },
    {
      name: 'manage_skill', description: 'Gestiona las habilidades de JARVIS, que son instrucciones guardadas para un tipo de tarea: lista, lee, guarda, activa, pausa o borra. Guarda solo si el usuario lo pide. El permiso lo pide JARVIS, no tú', group: 'habilidades',
      params: {
        action: oneOf(['listar', 'leer', 'guardar', 'activar', 'pausar', 'borrar']), name: { description: 'Nombre corto, con guiones', max: LIMITS.name, optional: true },
        description: { description: 'Con «guardar»: qué hace y cuándo usarla', max: LIMITS.description, optional: true },
        instructions: { description: 'Con «guardar»: los pasos, completos', max: LIMITS.body, optional: true },
      },
      say: (a) => (a.name ? t`Habilidad ${a.name}: ${tr(a.action)}` : t`Consultando las habilidades`),
      confirm: (a) => {
        if (a.action !== 'listar' && !a.name) throw new Error(t`Falta «name».`)
        if (a.action === 'borrar') return t`¿Borro la habilidad «${skills.find(a.name).name}»?`
        if (a.action !== 'guardar') return undefined
        const { old, skill } = taught(a)
        lesson.set(a, { old, skill })
        return `${old ? t`¿Cambio la habilidad «${skill.name}»?` : t`¿Guardo la habilidad «${skill.name}»?`}\n${skill.description}\n\n${skill.body}`
      },
      run: (a) => {
        if (a.action === 'listar') {
          const all = skills.all()
          return all.length ? `${all.length === 1 ? t`Tienes una habilidad.` : t`Tienes ${all.length} habilidades.`}\n${all.map((s) => `${s.name}: ${s.description}${s.enabled ? '' : ` (${t`pausada`})`}`).join('\n')}` : t`No tienes ninguna habilidad. Puedes crearlas en el panel Habilidades o pedírmelo.`
        }
        if (a.action === 'guardar') {
          const { old, skill } = lesson.get(a)!
          skills.save(old, skill)
          return t`Habilidad guardada. Escribe «/${skill.name}» o pídeme algo que encaje con ella.`
        }
        const s = skills.find(a.name)
        if (a.action === 'leer') return `${s.name}: ${s.description}\n\n${s.body}`
        if (a.action === 'borrar') skills.remove(s.name)
        else skills.save(s.name, { ...s, enabled: a.action === 'activar' })
        return a.action === 'borrar' ? t`He borrado la habilidad «${s.name}».` : a.action === 'activar' ? t`La habilidad «${s.name}» está activa.` : t`La habilidad «${s.name}» está pausada.`
      },
    },
    {
      name: 'send_message', description: 'Envía un mensaje por Telegram, WhatsApp, Discord, Slack, etc. a través de Hermes u OpenClaw (Moltbot). El permiso lo pide JARVIS, no tú', group: 'agentes',
      params: {
        agent: oneOf(Object.keys(INFO)), channel: { description: 'telegram, whatsapp, discord, slack, signal...', max: 30 },
        target: { description: 'Destinatario en ese canal', max: 200, optional: true }, message: { description: 'Texto', max: 4000 },
      },
      available: () => Object.keys(INFO).some((id) => installed().includes(id)),
      say: (a) => t`Enviando un mensaje por ${a.channel}`,
      confirm: (a) => `${a.target ? t`¿Envío este mensaje por ${a.channel} a ${a.target}?` : t`¿Envío este mensaje por ${a.channel}?`} «${a.message}»`,
      run: (a) => onHost('agent_send', a),
    },
    {
      name: 't3_threads', description: 'Los hilos de T3 Code de la carpeta de trabajo y cómo van. Con un título, lo último que ha respondido ese hilo', group: 'agentes',
      params: { title: { ...query('Título del hilo, o parte de él'), optional: true } },
      available: hasT3,
      say: () => t`Consultando ${AGENTS.t3.label}`,
      run: async (a) => {
        if (!a.title) {
          const all = JSON.parse(await onHost('t3_list')) as T3Thread[]
          if (!all.length) return t`No hay hilos de T3 Code en la carpeta de trabajo de los agentes.`
          return `${t`Hay ${all.length} hilos de T3 Code.`}\n${all.map((x) => `${x.title}: ${t3Status(x).toLowerCase()}`).join('\n')}`
        }
        const thread = await t3Thread(a.title)
        const answer = (JSON.parse(await onHost('t3_show', { thread: thread.id })) as Turn[]).findLast((m) => m.role === 'assistant' && m.content)
        return `${thread.title}: ${t3Status(thread).toLowerCase()}.${answer ? `\n${answer.content}` : ''}`
      },
    },
    {
      name: 't3_send', description: 'Escribe en un hilo que ya existe de T3 Code, para seguir con su tarea o contestarle. El permiso lo pide JARVIS, no tú', group: 'agentes',
      params: { title: query('Título del hilo, o parte de él'), message: { description: 'Texto', max: 8000 } },
      available: hasT3,
      say: (a) => t`Escribiendo en el hilo «${a.title}» de T3 Code`,
      confirm: async (a) => {
        const thread = await t3Thread(a.title)
        picked.set(a, thread)
        return t`¿Escribo esto en el hilo «${thread.title}» de T3 Code? «${a.message}»`
      },
      run: (a) => onHost('t3_send', { thread: picked.get(a)!.id, message: a.message }),
    },

    {
      name: 'new_thread', description: 'Empieza una conversación nueva con JARVIS, sin lo hablado hasta ahora', group: 'conversaciones', params: {},
      say: () => t`Empezando otra conversación`,
      run: () => {
        openThread(0)
        return t`Conversación nueva. Dime.`
      },
    },
    {
      name: 'list_threads', description: 'Lista las conversaciones anteriores con JARVIS', group: 'conversaciones', params: {},
      say: () => t`Consultando las conversaciones`,
      run: () => {
        const all = threads.list()
        return all.length ? `${t`Hay ${all.length} conversaciones.`}\n${all.slice(0, 20).map((x) => x.title).join('\n')}` : t`Todavía no hay ninguna conversación.`
      },
    },
    {
      name: 'open_thread', description: 'Vuelve a una conversación anterior con JARVIS', group: 'conversaciones',
      params: { about: query('De qué trataba') },
      say: (a) => t`Buscando la conversación sobre ${a.about}`,
      run: (a) => {
        const found = threads.list(a.about).find((x) => !x.current)
        if (!found) throw new Error(t`No encuentro ninguna conversación sobre «${a.about}».`)
        openThread(found.id)
        return t`Seguimos con «${found.title}».`
      },
    },
    {
      name: 'keep_thread', description: 'Conserva en el disco la conversación abierta, para que no se olvide al cerrar JARVIS', group: 'conversaciones', params: {},
      say: () => t`Conservando la conversación`,
      run: () => {
        if (!threads.current.id) throw new Error(t`Esta conversación todavía está vacía.`)
        threads.keep(threads.current.id, true)
        return t`La conversación queda guardada.`
      },
    },
  ]
}
