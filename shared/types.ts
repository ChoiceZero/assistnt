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
  configuracion: 'Configuración',
} as const
export type PanelId = keyof typeof PANELS
/** x and y are the panel centre as a fraction of the window; w and h are pixels. */
export interface PanelLayout { open: boolean; x: number; y: number; w: number; h: number }

export interface CustomApp { name: string; path: string }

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
    rate: number
    volume: number
  }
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
  agents: { workspace: string; allowEdits: boolean }
  customApps: CustomApp[]
}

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
  /** Ollama only: the program exists even if the server is stopped. */
  installed?: boolean
}

export interface SpeechStatus { stt: boolean; tts: boolean; models: string[]; voices: string[] }
export interface ToolInfo { name: string; description: string; group: string; confirms: boolean }
export interface AgentInfo { id: string; label: string; installed: boolean; ownPermissions: boolean; info: string[]; url: string }
export interface SystemInfo {
  os: string; host: string; cpu: string; cores: number; cpuLoad: number
  memTotal: number; memFree: number; diskTotal: number; diskFree: number
  gpu: string; uptime: number
}

/** Requests main sends to the interface because only it owns the camera, panels and dialogs. */
export type UiCommand =
  | 'camera_on' | 'camera_off' | 'camera_status' | 'hands_on' | 'hands_off' | 'describe_view'
  | 'open_panel' | 'close_panel' | 'apply_mode' | 'confirm'

export type MainEvent =
  | { type: 'command'; id: number; name: UiCommand; arg: string }
  | { type: 'thinking'; on: boolean }
  | { type: 'tool'; id: number; name: string; say: string; status: 'running' | 'ok' | 'error' }
  | { type: 'settings'; settings: Settings }
  | { type: 'memory' }
  | { type: 'pull'; model: string; status: string; percent: number; done: boolean; error?: string }

/** Every channel the renderer may call. The preload exposes exactly these. */
export interface Api {
  'settings:get': () => Settings
  'settings:patch': (patch: DeepPartial<Settings>) => Settings
  'settings:reset': () => Settings
  'assistant:send': (text: string) => Reply
  'assistant:cancel': () => void
  'assistant:clear': () => void
  'ai:status': () => AiStatus
  'ai:pull': (model: string) => void
  'ai:start': () => void
  'ai:secret': (provider: ProviderId, key: string) => void
  'speech:status': () => SpeechStatus
  'speech:transcribe': (wav: ArrayBuffer) => string
  'speech:synthesize': (text: string) => ArrayBuffer
  'memory:list': (query: string) => Memory[]
  'memory:save': (category: Category, text: string) => void
  'memory:update': (id: number, text: string, done: boolean) => void
  'memory:remove': (id: number) => void
  'memory:clear': () => void
  'actions:list': () => ActionRecord[]
  'actions:clear': () => void
  'system:info': () => SystemInfo
  'tools:list': () => ToolInfo[]
  'agents:list': () => AgentInfo[]
  'agents:run': (id: string, task: string) => string
  'agents:info': (id: string, what: string) => string
  'agents:cancel': () => void
  'agents:workspace': () => Settings
  'apps:add': (name: string) => Settings
  'ui:result': (id: number, ok: boolean, value: string) => void
  'log:error': (message: string) => void
}
export type Channel = keyof Api
