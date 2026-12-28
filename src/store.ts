import { useSyncExternalStore } from 'react'
import { language, type Language } from '../shared/i18n'
import { defaults, merge } from '../shared/settings'
import type { AiStatus, CameraState, CoreState, Gesture, OpenWindow, PanelId, PanelLayout, Settings, SpeechStatus } from '../shared/types'
import type { Host } from './bridge'
import type { Hand } from './vision/landmarks'

export const errorText = (e: unknown) => String((e as Error)?.message ?? e)

export interface Message { id: number; from: 'user' | 'jarvis' | 'action'; text: string; status?: 'running' | 'ok' | 'error'; /** data: address */ image?: string }

export interface State {
  /** In use; the setting may say "auto". */
  language: Language
  settings: Settings
  /** This computer: agents, programs and their permissions. */
  host: Host | null
  /** The container with everything else. `detail` is its last line of progress, or what went wrong. */
  infra: { state: 'starting' | 'online' | 'error' | 'stopped'; detail: string }
  ai: AiStatus | null
  speech: SpeechStatus | null
  mic: 'off' | 'on' | 'error'
  micError: string
  hearing: boolean
  awaiting: boolean
  transcribing: boolean
  thinking: boolean
  speaking: boolean
  executing: number
  failed: boolean
  heard: string
  camera: CameraState
  cameraError: string
  hands: boolean
  handCount: number
  gesture: Gesture | null
  messages: Message[]
  panels: Record<PanelId, PanelLayout>
  /** Back to front; the last one is active. */
  order: PanelId[]
  menu: boolean
  /** Windows of other programs inside the Ventanas panel, and the one in view. */
  windows: OpenWindow[]
  shown: string
  /** The first screen, with the first choices. */
  setup: boolean
  confirm: { id: number; question: string } | null
  /** What was said about the computer being about to turn off, while there is time to cancel it. */
  countdown: string
  pull: { model: string; status: string; percent: number } | null
  memoryVersion: number
  routinesVersion: number
  skillsVersion: number
  threadsVersion: number
}

const panel = (x: number, y: number, w: number, h: number, open = false): PanelLayout => ({ open, x, y, w, h })
export const PANEL_DEFAULTS: Record<PanelId, PanelLayout> = {
  conversacion: panel(0.16, 0.48, 380, 520, true),
  estado: panel(0.85, 0.42, 330, 390, true),
  // As big as fits: the styles have the limit.
  ventanas: panel(0.5, 0.5, 4000, 3000),
  hilos: panel(0.76, 0.5, 460, 620),
  ia: panel(0.78, 0.5, 420, 560),
  modelos: panel(0.74, 0.5, 480, 620),
  memoria: panel(0.76, 0.5, 440, 540),
  sistema: panel(0.82, 0.62, 400, 440),
  camara: panel(0.82, 0.55, 420, 420),
  gestos: panel(0.8, 0.5, 400, 540),
  herramientas: panel(0.76, 0.5, 460, 540),
  programas: panel(0.74, 0.5, 480, 620),
  agentes: panel(0.74, 0.5, 480, 580),
  habilidades: panel(0.74, 0.5, 480, 620),
  configuracion: panel(0.72, 0.5, 500, 620),
  escritorio: panel(0.74, 0.5, 480, 560),
  telefono: panel(0.8, 0.5, 400, 640),
  conexiones: panel(0.74, 0.5, 480, 600),
  seguridad: panel(0.75, 0.5, 460, 600),
  rutinas: panel(0.74, 0.5, 480, 600),
  supervision: panel(0.74, 0.5, 500, 620),
  ajustes: panel(0.7, 0.5, 560, 660),
  datos: panel(0.75, 0.5, 460, 640),
  ayuda: panel(0.74, 0.5, 480, 640),
  acerca: panel(0.76, 0.5, 440, 620),
}

/** The first screen appears before the settings arrive: it uses the look and the language of the last time. */
function remembered(): Settings {
  try {
    return merge(defaults, { ui: JSON.parse(localStorage.getItem('ui') ?? '{}') })
  } catch {
    return defaults
  }
}

let state: State = {
  language: language(), settings: remembered(), host: null, infra: { state: 'starting', detail: '' }, ai: null, speech: null, mic: 'off', micError: '', hearing: false, awaiting: false, transcribing: false,
  thinking: false, speaking: false, executing: 0, failed: false, heard: '', camera: 'DISABLED', cameraError: '', hands: false,
  handCount: 0, gesture: null, messages: [], panels: PANEL_DEFAULTS, order: ['estado', 'conversacion'], menu: false, windows: [], shown: '', setup: false, confirm: null, countdown: '', pull: null, memoryVersion: 0, routinesVersion: 0, skillsVersion: 0, threadsVersion: 0,
}
const listeners = new Set<() => void>()
export const get = () => state
export function set(patch: Partial<State>): void {
  if ((Object.keys(patch) as (keyof State)[]).every((k) => Object.is(patch[k], state[k]))) return
  state = { ...state, ...patch }
  listeners.forEach((l) => l())
}
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l))
export const useApp = <T>(select: (s: State) => T): T => useSyncExternalStore(subscribe, () => select(state))

/** What JARVIS is really doing, most important first. */
export const coreState = (s: State): CoreState =>
  s.failed ? 'error' : s.confirm ? (s.speaking ? 'speaking' : 'listening') : s.executing > 0 ? 'executing' : s.speaking ? 'speaking' : s.thinking ? 'thinking'
  : s.transcribing ? 'processing' : (s.awaiting || s.hearing) && s.infra.state === 'online' ? 'listening' : 'idle'

/** Values that change every frame; the hologram reads them directly instead of re-rendering React. */
export const live = {
  level: 0,
  hands: [] as Hand[],
  aspect: 4 / 3,
  coreScale: 1,
  cursor: { x: 0.5, y: 0.5, seen: 0, pinched: false },
}
