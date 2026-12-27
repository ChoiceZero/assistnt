import type { ProviderId } from './providers'

export type Mode = 'normal' | 'escritorio' | 'vision' | 'holografico' | 'silencioso' | 'privacidad'
export const MODES: Record<Mode, string> = {
  normal: 'Normal',
  escritorio: 'Escritorio',
  vision: 'Visión',
  holografico: 'Holográfico',
  silencioso: 'Silencioso',
  privacidad: 'Privacidad',
}

export type CameraState = 'DISABLED' | 'REQUESTING_PERMISSION' | 'INITIALIZING' | 'ACTIVE' | 'STOPPING' | 'ERROR'
export type CoreState = 'idle' | 'listening' | 'processing' | 'thinking' | 'speaking' | 'executing' | 'error'

export const GESTURES = {
  OPEN_PALM: 'Mano abierta',
  CLOSED_FIST: 'Puño cerrado',
  PINCH: 'Pinza',
  HORIZONTAL_MOVE: 'Movimiento horizontal',
  VERTICAL_MOVE: 'Movimiento vertical',
  TWO_HANDS_SPREAD: 'Dos manos separándose',
  TWO_HANDS_CONTRACT: 'Dos manos acercándose',
} as const
export type Gesture = keyof typeof GESTURES

export const PANELS = {
  conversacion: 'Conversación',
  ia: 'Inteligencia artificial',
  memoria: 'Memoria',
  sistema: 'Sistema Windows',
  camara: 'Cámara',
  gestos: 'Gestos',
  herramientas: 'Herramientas',
  agentes: 'Agentes',
  estado: 'Estado general',
  escritorio: 'Escritorio',
  telefono: 'Teléfono',
  conexiones: 'Conexiones',
  seguridad: 'Seguridad',
  configuracion: 'Configuración',
} as const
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
    sttModel: string
    voice: string
    /** ElevenLabs is optional and sends what JARVIS says to its servers. */
    engine: 'piper' | 'elevenlabs'
    elevenVoice: string
    rate: number
    volume: number
  }
  images: { provider: '' | 'openai' | 'gemini' | 'xai'; model: string }
  email: { server: string; user: string }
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
    theme: 'electrico' | 'cian' | 'hielo'
    panels: Partial<Record<PanelId, PanelLayout>>
  }
}

/** What belongs to this computer and never leaves the desktop application. */
export interface HostConfig { workspace: string; allowEdits: boolean; apps: string[] }
/** What the application tells the core about the computer. */
export interface HostInfo { apps: string[]; agents: string[]; phone: boolean; secrets: Record<string, { host: string; value: string }> }
/** Everything the core may ask the application to do on the computer. */
export type HostFunction =
  | 'open_app' | 'open_folder' | 'open_file' | 'search_files' | 'create_folder' | 'locate' | 'trash'
  | 'window' | 'window_find' | 'window_list' | 'system_info' | 'agent_run' | 'agent_chat' | 'agent_info' | 'agent_send'
  | 'phone_look' | 'phone_act' | 'save_image'

export type DeepPartial<T> = { [K in keyof T]?: T[K] extends unknown[] ? T[K] : T[K] extends object ? DeepPartial<T[K]> : T[K] }

export const CATEGORIES = {
  personal: 'Personal',
  conversacion: 'Conversaciones',
  preferencia: 'Preferencias',
  tarea: 'Tareas',
} as const
export type Category = keyof typeof CATEGORIES
export interface Memory { id: number; category: Category; text: string; done: boolean; updatedAt: number }
export interface ActionRecord { id: number; at: number; tool: string; args: string; ok: boolean; result: string }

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
export interface AgentInfo { id: string; label: string; installed: boolean; ownPermissions: boolean; info: string[]; url: string }
/** `image` is a PNG in base64. It stays in the interface; the core only gets the names. */
export interface PhoneScreen { elements: { label: string; x: number; y: number }[]; image: string }
export interface OpenWindow { id: string; title: string; app: string }
export interface SystemInfo {
  os: string; host: string; cpu: string; cores: number; cpuLoad: number
  memTotal: number; memFree: number; diskTotal: number; diskFree: number
  gpu: string; uptime: number
}

/** Requests the core sends to the application, which owns the camera, panels, dialogs and the computer. */
export type UiCommand =
  | 'camera_on' | 'camera_off' | 'camera_status' | 'hands_on' | 'hands_off' | 'describe_view'
  | 'open_panel' | 'close_panel' | 'close_panels' | 'apply_mode' | 'confirm' | 'host'

export type MainEvent =
  | { type: 'command'; id: number; name: UiCommand; arg: string }
  | { type: 'thinking'; on: boolean }
  | { type: 'tool'; id: number; name: string; say: string; status: 'running' | 'ok' | 'error' }
  | { type: 'settings'; settings: Settings }
  | { type: 'memory' }
  /** Something the user should know that is not the answer to anything. */
  | { type: 'notice'; text: string }
  | { type: 'pull'; model: string; status: string; percent: number; done: boolean; error?: string }

/** Every request the core accepts. Audio travels as base64. */
export interface CoreApi {
  'settings:get': () => Settings
  'settings:patch': (patch: DeepPartial<Settings>) => Settings
  'settings:reset': () => Settings
  'assistant:send': (text: string) => Reply
  'assistant:cancel': () => void
  'assistant:clear': () => void
  'ai:status': () => AiStatus
  'ai:pull': (model: string) => void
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
  'ui:result': (id: number, ok: boolean, value: string) => void
  'log:error': (message: string) => void
}
export type CoreChannel = keyof CoreApi
