import { LANGUAGES } from './i18n'
import { PROVIDERS } from './providers'
import { LEVELS, MODES, type DeepPartial, type Settings } from './types'

export const defaults: Settings = {
  userName: '',
  mode: 'normal',
  ai: { provider: 'ollama', baseUrl: {}, model: {}, temperature: 0.4, contextTokens: 8192, headroomUrl: '', instructions: '', maxSteps: 6, historyMessages: 24, keepThreads: false, memories: 5 },
  voice: {
    micEnabled: true, wakeEnabled: true, wakeWord: 'jarvis', micId: '', sensitivity: 0.5, language: 'es',
    silenceMs: 800, awaitMs: 8000, chime: true, interrupt: true, sttModel: 'ggml-base-q5_1.bin', voice: 'es_ES-davefx-medium.onnx', engine: 'piper', elevenVoice: '', rate: 1, volume: 0.9,
  },
  images: { provider: '', model: '' },
  email: { server: '', user: '', count: 5 },
  search: { language: 'es', results: 6 },
  supervision: { level: 'elegir', ask: {}, waitS: 55, voiceAnswers: true },
  updates: { check: false },
  routines: { enabled: true, speak: true, stopOnError: false },
  camera: { deviceId: '', width: 640, fps: 30, voiceControl: true },
  gestures: {
    enabled: true, confidence: 0.6, pinchOn: 0.3, smoothing: 0.5, dwellMs: 350, cooldownMs: 700, moveSpeed: 1.2,
    active: {
      OPEN_PALM: true, CLOSED_FIST: true, PINCH: true, HORIZONTAL_MOVE: true, VERTICAL_MOVE: true,
      TWO_HANDS_SPREAD: true, TWO_HANDS_CONTRACT: true,
    },
  },
  ui: { brightness: 1, opacity: 0.86, motion: 1, scale: 1, language: 'auto', look: 'oscuro', theme: 'electrico', accent: '#2f8dff', hologram: true, clock: true, dock: true, panels: {} },
}

/** [min, max] by path. The settings screen reads the same table. */
export const RANGES: Record<string, [number, number]> = {
  'ai.temperature': [0, 1.5],
  'ai.contextTokens': [2048, 131072],
  'ai.maxSteps': [1, 20],
  'ai.historyMessages': [2, 100],
  'ai.memories': [0, 20],
  'email.count': [1, 20],
  'search.results': [1, 15],
  'supervision.waitS': [10, 300],
  'voice.sensitivity': [0, 1],
  'voice.silenceMs': [400, 2500],
  'voice.awaitMs': [3000, 20000],
  'voice.rate': [0.6, 1.8],
  'voice.volume': [0, 1],
  'camera.width': [320, 1920],
  'camera.fps': [10, 60],
  'gestures.confidence': [0.3, 0.95],
  'gestures.pinchOn': [0.15, 0.5],
  'gestures.smoothing': [0, 0.95],
  'gestures.dwellMs': [100, 1500],
  'gestures.cooldownMs': [100, 3000],
  'gestures.moveSpeed': [0.5, 4],
  'ui.brightness': [0.5, 1.5],
  'ui.opacity': [0.3, 1],
  'ui.motion': [0, 1.5],
  'ui.scale': [0.8, 1.4],
}
const CHOICES: Record<string, string[]> = {
  mode: Object.keys(MODES),
  'supervision.level': Object.keys(LEVELS),
  'ai.provider': Object.keys(PROVIDERS),
  'voice.engine': ['piper', 'elevenlabs'],
  'images.provider': ['', 'openai', 'gemini', 'xai'],
  'ui.language': ['auto', ...Object.keys(LANGUAGES)],
  'ui.look': ['auto', 'claro', 'oscuro'],
  'ui.theme': ['electrico', 'cian', 'hielo', 'propio'],
}
/** Maps whose keys are data, so they cannot be checked against the defaults. */
const OPEN = new Set(['ai.baseUrl', 'ai.model', 'supervision.ask', 'ui.panels'])

const plain = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Applies a patch, ignoring unknown keys and wrong types and clamping numbers. */
export function merge(base: Settings, patch: DeepPartial<Settings> | unknown): Settings {
  const walk = (a: Record<string, unknown>, b: unknown, path: string): Record<string, unknown> => {
    const out = { ...a }
    if (!plain(b)) return out
    for (const [key, value] of Object.entries(b)) {
      if (key === '__proto__') continue
      const at = path ? `${path}.${key}` : key
      if (OPEN.has(path)) {
        if (typeof value === 'string' ? value.length < 500 : path === 'ui.panels' && plain(value)) out[key] = value
        continue
      }
      const current = a[key]
      if (current === undefined) continue
      if (plain(current)) out[key] = walk(current, value, at)
      else if (typeof value !== typeof current) continue
      else if (typeof value === 'number') {
        const [min, max] = RANGES[at] ?? [-Infinity, Infinity]
        if (Number.isFinite(value)) out[key] = Math.min(max, Math.max(min, value))
      } else if (typeof value === 'string') {
        if (value.length < (at === 'ai.instructions' ? 4000 : 500) && (CHOICES[at]?.includes(value) ?? true) && (at !== 'ui.accent' || /^#[0-9a-f]{6}$/i.test(value))) out[key] = value
      } else out[key] = value
    }
    return out
  }
  return walk(base as unknown as Record<string, unknown>, patch, '') as unknown as Settings
}
