import { useSyncExternalStore } from 'react'
import { defaults } from '../shared/settings'
import type { AiStatus, Api, CameraState, Channel, CoreState, Gesture, MainEvent, PanelId, PanelLayout, Settings, SpeechStatus } from '../shared/types'
import type { Hand } from './vision/landmarks'

declare global {
  interface Window {
    jarvis: {
      call: (channel: string, ...args: unknown[]) => Promise<unknown>
      onEvent: (listener: (e: MainEvent) => void) => () => void
    }
  }
}

/** Electron prefixes errors that cross processes; people should not see that part. */
export const errorText = (e: unknown) => String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']+': (\w*Error: )?/, '')

export async function call<C extends Channel>(channel: C, ...args: Parameters<Api[C]>): Promise<ReturnType<Api[C]>> {
  try {
    return (await window.jarvis.call(channel, ...args)) as ReturnType<Api[C]>
  } catch (e) {
    throw new Error(errorText(e))
  }
}

export interface Message { id: number; from: 'user' | 'jarvis' | 'action'; text: string; status?: 'running' | 'ok' | 'error' }

export interface State {
  settings: Settings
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
  confirm: { id: number; question: string } | null
  pull: { model: string; status: string; percent: number } | null
  memoryVersion: number
}

const panel = (x: number, y: number, w: number, h: number, open = false): PanelLayout => ({ open, x, y, w, h })
export const PANEL_DEFAULTS: Record<PanelId, PanelLayout> = {
  conversacion: panel(0.17, 0.48, 380, 520, true),
  estado: panel(0.85, 0.36, 330, 330, true),
  ia: panel(0.78, 0.5, 420, 560),
  memoria: panel(0.76, 0.5, 440, 540),
  sistema: panel(0.82, 0.62, 400, 440),
  camara: panel(0.82, 0.55, 420, 420),
  gestos: panel(0.8, 0.5, 400, 540),
  herramientas: panel(0.76, 0.5, 460, 540),
  agentes: panel(0.74, 0.5, 480, 580),
  configuracion: panel(0.72, 0.5, 500, 620),
}

let state: State = {
  settings: defaults, ai: null, speech: null, mic: 'off', micError: '', hearing: false, awaiting: false, transcribing: false,
  thinking: false, speaking: false, executing: 0, failed: false, heard: '', camera: 'DISABLED', cameraError: '', hands: false,
  handCount: 0, gesture: null, messages: [], panels: PANEL_DEFAULTS, order: ['estado', 'conversacion'], menu: false, confirm: null, pull: null, memoryVersion: 0,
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
  : s.transcribing ? 'processing' : s.awaiting || s.hearing ? 'listening' : 'idle'

/** Values that change every frame; the hologram reads them directly instead of re-rendering React. */
export const live = {
  level: 0,
  hands: [] as Hand[],
  aspect: 4 / 3,
  coreScale: 1,
  cursor: { x: 0.5, y: 0.5, seen: 0, pinched: false },
}
