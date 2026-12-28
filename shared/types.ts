import { texts, type Language } from './i18n'
import type { LocalModel, ModelKind } from './models'
import type { ProviderId } from './providers'
import type { Routine, RoutineDraft } from './routines'
import type { Skill } from './skills'

export type Mode = 'normal' | 'escritorio' | 'vision' | 'holografico' | 'silencioso' | 'privacidad'
export const MODES: Record<Mode, string> = texts({
  normal: 'Normal',
  escritorio: 'Escritorio',
  vision: 'Visión',
  holografico: 'Holográfico',
  silencioso: 'Silencioso',
  privacidad: 'Privacidad',
})

/** Who decides before JARVIS does something. */
export const LEVELS = texts({
  preguntar: 'Preguntar todo',
  elegir: 'Preguntar solo algunas cosas',
  aceptar: 'Aceptar todo',
})
export type Level = keyof typeof LEVELS

export type CameraState = 'DISABLED' | 'REQUESTING_PERMISSION' | 'INITIALIZING' | 'ACTIVE' | 'STOPPING' | 'ERROR'
export type CoreState = 'idle' | 'listening' | 'processing' | 'thinking' | 'speaking' | 'executing' | 'error'

export const GESTURES = texts({
  OPEN_PALM: 'Mano abierta',
  CLOSED_FIST: 'Puño cerrado',
  PINCH: 'Pinza',
  HORIZONTAL_MOVE: 'Movimiento horizontal',
  VERTICAL_MOVE: 'Movimiento vertical',
  TWO_HANDS_SPREAD: 'Dos manos separándose',
  TWO_HANDS_CONTRACT: 'Dos manos acercándose',
})
export type Gesture = keyof typeof GESTURES

export const PANELS = texts({
  conversacion: 'Conversación',
  ventanas: 'Ventanas',
  hilos: 'Hilos',
  ia: 'Inteligencia artificial',
  modelos: 'Modelos locales',
  memoria: 'Memoria',
  sistema: 'Sistema',
  camara: 'Cámara',
  gestos: 'Gestos',
  herramientas: 'Herramientas',
  agentes: 'Agentes',
  habilidades: 'Habilidades',
  programas: 'Programas',
  estado: 'Estado general',
  escritorio: 'Escritorio',
  telefono: 'Teléfono',
  conexiones: 'Conexiones',
  seguridad: 'Seguridad',
  rutinas: 'Rutinas',
  supervision: 'Supervisión',
  configuracion: 'Configuración',
  ajustes: 'Todos los ajustes',
  datos: 'Tus datos',
  ayuda: 'Ayuda',
  acerca: 'Acerca de',
})
export type PanelId = keyof typeof PANELS
/** x and y are the panel centre as a fraction of the window; w and h are pixels. */
export interface PanelLayout { open: boolean; x: number; y: number; w: number; h: number }

export interface Settings {
  userName: string
  mode: Mode
  ai: {
    provider: ProviderId
    baseUrl: Record<string, string>
    model: Record<string, string>
    temperature: number
    contextTokens: number
    headroomUrl: string
    /** Added by the user to the fixed character. */
    instructions: string
    /** Tool rounds before it has to answer. */
    maxSteps: number
    historyMessages: number
    /** Write every conversation to disk, not only the ones the user keeps. */
    keepThreads: boolean
    memories: number
  }
  voice: {
    micEnabled: boolean
    wakeEnabled: boolean
    wakeWord: string
    micId: string
    sensitivity: number
    language: string
    silenceMs: number
    awaitMs: number
    chime: boolean
    /** Listen while speaking, so the user can cut in. */
    interrupt: boolean
    sttModel: string
    voice: string
    /** ElevenLabs is optional and sends what JARVIS says to its servers. */
    engine: 'piper' | 'elevenlabs'
    elevenVoice: string
    rate: number
    volume: number
  }
  images: { provider: '' | 'openai' | 'gemini' | 'xai'; model: string }
  email: { server: string; user: string; count: number }
  search: { language: string; results: number }
  supervision: {
    level: Level
    /** By tool, for the level in between: 'siempre', 'nunca', or nothing to ask when it is delicate. */
    ask: Record<string, string>
    waitS: number
    voiceAnswers: boolean
  }
  /** Asking GitHub for a new version shows it the address of this computer. */
  updates: { check: boolean }
  routines: { enabled: boolean; speak: boolean; stopOnError: boolean }
  camera: { deviceId: string; width: number; fps: number; voiceControl: boolean }
  gestures: {
    enabled: boolean
    confidence: number
    pinchOn: number
    smoothing: number
    dwellMs: number
    cooldownMs: number
    moveSpeed: number
    active: Record<Gesture, boolean>
  }
  ui: {
    brightness: number
    opacity: number
    motion: number
    scale: number
    /** "auto" follows the computer. */
    language: 'auto' | Language
    /** "auto" follows the computer. */
    look: 'auto' | 'claro' | 'oscuro'
    /** The accent colour; with "propio" it is the one in `accent`. */
    theme: 'electrico' | 'cian' | 'hielo' | 'propio'
    accent: string
    hologram: boolean
    clock: boolean
    /** Show what is opened inside JARVIS. */
    dock: boolean
    panels: Partial<Record<PanelId, PanelLayout>>
  }
}

/** What belongs to this computer and never leaves the desktop application. */
/** The programs of the computer, by name, and the package managers it has. */
export interface Programs { apps: string[]; sources: string[] }
export interface HostConfig { workspace: string; allowEdits: boolean; apps: string[]; autostart: boolean }
/** What the application tells the core about the computer. */
export interface HostInfo { apps: string[]; /** Every program there is, authorised or not. */ installed: string[]; agents: string[]; phone: boolean; secrets: Record<string, { host: string; value: string }> }
/** Everything the core may ask the application to do on the computer. */
export type HostFunction =
  | 'open_app' | 'open_program' | 'apps_list' | 'apps_manage' | 'open_folder' | 'open_file' | 'search_files' | 'create_folder' | 'locate' | 'trash'
  | 'window' | 'window_find' | 'window_list' | 'system_info' | 'agent_run' | 'agent_chat' | 'agent_info' | 'agent_extend' | 'agent_send'
  | 't3_list' | 't3_show' | 't3_send' | 't3_start'
  | 'phone_look' | 'phone_act' | 'pc_find' | 'pc_look' | 'pc_act' | 'power' | 'save_image'

export type DeepPartial<T> = { [K in keyof T]?: T[K] extends unknown[] ? T[K] : T[K] extends object ? DeepPartial<T[K]> : T[K] }

export const CATEGORIES = texts({
  personal: 'Personal',
  conversacion: 'Conversaciones',
  preferencia: 'Preferencias',
  tarea: 'Tareas',
})
export type Category = keyof typeof CATEGORIES
export interface Memory { id: number; category: Category; text: string; done: boolean; updatedAt: number }
export interface Turn { role: 'user' | 'assistant'; content: string }
/** One conversation. `kept` means that it is on disk. */
export interface Thread { id: number; title: string; at: number; kept: boolean; messages: Turn[] }
export interface ThreadInfo { id: number; title: string; at: number; kept: boolean; current: boolean }
/** A thread of T3 Code in the agents' folder. */
export interface T3Thread { id: string; title: string; status: string; /** It has asked something. */ waiting: boolean; at: string; link: string }
export interface ActionRecord { id: number; at: number; tool: string; args: string; ok: boolean; result: string }

export interface Stats {
  memories: number; tasks: number; tasksDone: number; routines: number
  /** The last 14 days, oldest first. */
  orders: { day: string; count: number }[]
  /** Among the ones still in the history. */
  actions: number; actionsOk: number
}

export interface Release { version: string; date: string; /** As written on GitHub. */ notes: string }
/** `at` is when GitHub was last asked, 0 if never. `newer` is empty when this is the last version. */
export interface Updates { at: number; releases: Release[]; newer: string }

export interface Reply {
  text: string
  /** What to say aloud when it differs from the text (long lists, paths). */
  speech?: string
  error?: boolean
  /** The assistant asked something: listen for the answer without the wake word. */
  expectReply?: boolean
}

export interface AiStatus {
  provider: ProviderId
  local: boolean
  online: boolean
  detail: string
  models: string[]
  model: string
  modelReady: boolean
  hasKey: boolean
}

export interface SpeechStatus { stt: boolean; tts: boolean; models: string[]; voices: string[] }
export interface ToolInfo { name: string; description: string; group: string; confirms: boolean }
export interface AgentInfo { id: string; label: string; installed: boolean; ownPermissions: boolean; info: string[]; /** «plugin instalar», «habilidad quitar»... */ extend: string[]; url: string }
/** `image` is a PNG in base64. It stays in the interface; the core only gets the names. */
export interface PhoneScreen { elements: { label: string; x: number; y: number }[]; image: string }
export interface PcScreen { title: string; elements: { label: string; kind: string; x: number; y: number }[] }
export interface OpenWindow { id: string; title: string; app: string }
export interface SystemInfo {
  os: string; host: string; cpu: string; cores: number; cpuLoad: number
  memTotal: number; memFree: number; diskTotal: number; diskFree: number
  gpu: string; uptime: number
}

/** Requests the core sends to the application, which owns the camera, panels, dialogs and the computer. */
export type UiCommand =
  | 'camera_on' | 'camera_off' | 'camera_status' | 'hands_on' | 'hands_off' | 'describe_view'
  | 'open_panel' | 'close_panel' | 'close_panels' | 'apply_mode' | 'confirm' | 'host' | 'server'

export type MainEvent =
  | { type: 'command'; id: number; name: UiCommand; arg: string }
  /** That question no longer needs an answer. */
  | { type: 'dismiss'; id: number }
  | { type: 'thinking'; on: boolean }
  | { type: 'tool'; id: number; name: string; say: string; status: 'running' | 'ok' | 'error' }
  | { type: 'settings'; settings: Settings }
  | { type: 'memory' }
  /** Another conversation is open: these are its messages. */
  | { type: 'thread'; messages: Turn[] }
  /** The list of conversations has changed. */
  | { type: 'threads' }
  | { type: 'skills' }
  /** The list or what is running has changed. */
  | { type: 'routines' }
  /** What one step of a routine has answered. */
  | { type: 'routine'; reply: Reply }
  /** Something the user should know that is not the answer to anything. */
  | { type: 'notice'; text: string }
  | { type: 'pull'; model: string; status: string; percent: number; done: boolean; error?: string }

/** Every request the core accepts. Audio travels as base64. */
export interface Option { group: string; path: string; label: string; value: string; choices: [string, string][]; range: [number, number] | null }
export interface CoreApi {
  'settings:get': () => Settings
  'settings:patch': (patch: DeepPartial<Settings>) => Settings
  'settings:reset': () => Settings
  /** For the command line, which has no table of settings of its own. */
  'options:list': () => Option[]
  /** With null, back to its original value. */
  'options:set': (path: string, value: string | null) => Option
  'assistant:send': (text: string) => Reply
  'assistant:cancel': () => void
  /** Newest first; with text, the ones that have it. */
  'threads:list': (query: string) => ThreadInfo[]
  /** Interrupts what is running. With 0, a new conversation. */
  'threads:open': (id: number) => void
  'threads:keep': (id: number, on: boolean) => void
  'threads:remove': (id: number) => void
  'ai:status': () => AiStatus
  'ai:pull': (model: string) => void
  /** The local ones, in use or not, and the ones that can be downloaded. */
  'models:list': () => LocalModel[]
  /** Never the one in use nor the ones that come with the container. */
  'models:remove': (kind: ModelKind, id: string) => void
  'speech:pull': (id: string) => void
  'speech:status': () => SpeechStatus
  /** The voices of the user's ElevenLabs account. */
  'speech:voices': () => { id: string; name: string }[]
  'speech:transcribe': (wav: string) => string
  'speech:synthesize': (text: string) => string
  'memory:list': (query: string) => Memory[]
  'memory:save': (category: Category, text: string) => void
  'memory:update': (id: number, text: string, done: boolean) => void
  'memory:remove': (id: number) => void
  'memory:clear': () => void
  'actions:list': () => ActionRecord[]
  'actions:clear': () => void
  'tools:list': () => ToolInfo[]
  'agents:run': (id: string, task: string) => string
  /** Plugins and skills of an agent, with its own commands. */
  'agents:extend': (id: string, kind: string, action: string, name: string) => string
  'apps:manage': (action: string, name: string, source: string) => string
  'skills:list': () => Skill[]
  /** `old` is the name of the one it replaces, or empty for a new one. */
  'skills:save': (old: string, skill: Skill) => void
  'skills:remove': (name: string) => void
  'routines:list': () => (Routine & { running: boolean })[]
  /** With id 0 it is a new one. */
  'routines:save': (id: number, routine: RoutineDraft) => void
  'routines:remove': (id: number) => void
  'routines:run': (id: number) => void
  /** First thing on every connection: the container knows neither the time zone nor the language of the computer. */
  'app:hello': (zone: string, language: string) => void
  /** Once per start of the application. */
  'app:opened': () => void
  /** Nobody has used this JARVIS yet. */
  'setup:pending': () => boolean
  'updates:list': (when: 'stored' | 'daily' | 'now') => Updates
  'stats:get': () => Stats
  /** One JSON file, without keys. */
  'data:export': () => string
  /** Adds to what there is or replaces it. All of it or nothing. */
  'data:import': (file: string, replace: boolean) => { memories: number; routines: number; skills: number; threads: number }
  /** Back to the first day. */
  'data:clear': () => void
  'setup:done': () => void
  'ui:result': (id: number, ok: boolean, value: string) => void
  'log:error': (message: string) => void
}
export type CoreChannel = keyof CoreApi
