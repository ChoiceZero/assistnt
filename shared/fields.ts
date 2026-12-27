import { LANGUAGES } from './i18n'
import { defaults, RANGES } from './settings'
import { PROVIDERS } from './providers'
import { MODES } from './types'

export type Options = [string, string][]
/** Lists only known while running: devices, files in the container, voices of an account. */
export type Live = 'mics' | 'cameras' | 'whisper' | 'piper' | 'eleven'
export interface Field {
  path: string
  label: string
  /** Also in Configuración, the short panel. */
  common?: boolean
  options?: Options | Live
  /** Several lines. */
  long?: boolean
  unit?: string
  step?: number
  placeholder?: string
}

const numbers = (list: number[], text: (n: number) => string): Options => list.map((n) => [String(n), text(n)])
const SPOKEN: Options = Object.entries(LANGUAGES)

/** Every setting there is, in one place. A test checks that none is missing. */
export const FIELDS: Record<string, Field[]> = {
  General: [
    { path: 'userName', label: 'Cómo quieres que te llame', common: true },
    { path: 'mode', label: 'Modo', options: Object.entries(MODES) },
    { path: 'updates.check', label: 'Buscar una versión nueva una vez al día' },
  ],
  Supervisión: [
    { path: 'supervision.level', label: 'Permisos antes de actuar' },
    { path: 'supervision.waitS', label: 'Espera antes de dar un no por respuesta', unit: ' s', step: 5 },
    { path: 'supervision.voiceAnswers', label: 'Aceptar un «sí» dicho en voz alta' },
  ],
  Rutinas: [
    { path: 'routines.enabled', label: 'Automatizaciones en marcha' },
    { path: 'routines.speak', label: 'Leer en voz alta lo que responden las rutinas' },
    { path: 'routines.stopOnError', label: 'Parar una rutina cuando falla un paso' },
  ],
  Voz: [
    { path: 'voice.micEnabled', label: 'Micrófono encendido', common: true },
    { path: 'voice.wakeEnabled', label: 'Responder al oír la palabra de activación', common: true },
    { path: 'voice.wakeWord', label: 'Palabra de activación', common: true },
    { path: 'voice.micId', label: 'Micrófono', options: 'mics', common: true },
    { path: 'voice.sensitivity', label: 'Sensibilidad', common: true },
    { path: 'voice.silenceMs', label: 'Silencio que termina una frase', unit: ' ms', step: 50 },
    { path: 'voice.awaitMs', label: 'Espera tras la palabra de activación', unit: ' ms', step: 500 },
    { path: 'voice.chime', label: 'Tono al oír la palabra de activación' },
    { path: 'voice.interrupt', label: 'Poder interrumpir a JARVIS hablando' },
    { path: 'voice.language', label: 'Idioma que hablas', options: [...SPOKEN, ['auto', 'Detectar']], common: true },
    { path: 'voice.sttModel', label: 'Modelo de Whisper', options: 'whisper' },
    { path: 'voice.engine', label: 'Motor de voz', options: [['piper', 'Piper, en este ordenador'], ['elevenlabs', 'ElevenLabs, externo y de pago']] },
    { path: 'voice.voice', label: 'Voz de Piper', options: 'piper', common: true },
    { path: 'voice.elevenVoice', label: 'Voz de ElevenLabs', options: 'eleven' },
    { path: 'voice.rate', label: 'Velocidad', common: true },
    { path: 'voice.volume', label: 'Volumen', common: true },
  ],
  'Inteligencia artificial': [
    { path: 'ai.provider', label: 'Motor', options: Object.entries(PROVIDERS).map(([id, p]) => [id, p.label]) },
    { path: 'ai.model', label: 'Modelo de este motor', placeholder: 'El recomendado' },
    { path: 'ai.baseUrl', label: 'Dirección de este motor' },
    { path: 'ai.instructions', label: 'Instrucciones propias', long: true, placeholder: 'Trátame de usted y responde en una frase.' },
    { path: 'ai.temperature', label: 'Temperatura (motores locales)' },
    { path: 'ai.contextTokens', label: 'Contexto', options: numbers([2048, 4096, 8192, 16384, 32768, 65536, 131072], (n) => `${n / 1024}K tokens`), common: true },
    { path: 'ai.maxSteps', label: 'Herramientas seguidas como mucho', step: 1 },
    { path: 'ai.historyMessages', label: 'Mensajes de la conversación que recuerda', step: 2 },
    { path: 'ai.keepThreads', label: 'Conservar todas las conversaciones en el disco' },
    { path: 'ai.memories', label: 'Recuerdos que acompañan a cada pregunta', step: 1 },
    { path: 'ai.headroomUrl', label: 'Compresión con Headroom (opcional)', placeholder: 'http://localhost:8787' },
  ],
  Conexiones: [
    { path: 'search.language', label: 'Idioma de las búsquedas', options: [...SPOKEN, ['all', 'Cualquiera']] },
    { path: 'search.results', label: 'Resultados por búsqueda', step: 1 },
    { path: 'email.user', label: 'Dirección de correo' },
    { path: 'email.server', label: 'Servidor IMAP', placeholder: 'imap.gmail.com' },
    { path: 'email.count', label: 'Correos que lee de una vez', step: 1 },
    { path: 'images.provider', label: 'Proveedor de imágenes', options: [['', 'Ninguno'], ['openai', 'OpenAI'], ['gemini', 'Google Gemini'], ['xai', 'xAI Grok']] },
    { path: 'images.model', label: 'Modelo de imágenes', placeholder: 'El recomendado' },
  ],
  Cámara: [
    { path: 'camera.voiceControl', label: 'Permitir encenderla y apagarla con órdenes', common: true },
    { path: 'camera.deviceId', label: 'Dispositivo', options: 'cameras', common: true },
    { path: 'camera.width', label: 'Resolución', options: [['640', '640 × 480'], ['1280', '1280 × 720'], ['1920', '1920 × 1080']] },
    { path: 'camera.fps', label: 'Fotogramas por segundo', options: numbers([15, 30, 60], String) },
  ],
  Gestos: [
    { path: 'gestures.enabled', label: 'Reconocer las manos al encender la cámara', common: true },
    { path: 'gestures.active.OPEN_PALM', label: 'Mano abierta: abre el menú' },
    { path: 'gestures.active.CLOSED_FIST', label: 'Puño: cierra el menú o el panel activo' },
    { path: 'gestures.active.PINCH', label: 'Pinza: pulsa o arrastra' },
    { path: 'gestures.active.HORIZONTAL_MOVE', label: 'Palma en horizontal: desplaza el panel' },
    { path: 'gestures.active.VERTICAL_MOVE', label: 'Palma en vertical: desplaza el panel' },
    { path: 'gestures.active.TWO_HANDS_SPREAD', label: 'Separar las manos: amplía el panel' },
    { path: 'gestures.active.TWO_HANDS_CONTRACT', label: 'Juntar las manos: reduce el panel' },
    { path: 'gestures.confidence', label: 'Confianza mínima' },
    { path: 'gestures.pinchOn', label: 'Apertura que cuenta como pinza', step: 0.01 },
    { path: 'gestures.smoothing', label: 'Suavizado' },
    { path: 'gestures.dwellMs', label: 'Tiempo de validación', unit: ' ms', step: 50 },
    { path: 'gestures.cooldownMs', label: 'Pausa entre gestos', unit: ' ms', step: 50 },
    { path: 'gestures.moveSpeed', label: 'Velocidad mínima para desplazar', step: 0.1 },
  ],
  Interfaz: [
    { path: 'ui.language', label: 'Idioma', options: [['auto', 'El del ordenador'], ...SPOKEN], common: true },
    { path: 'ui.look', label: 'Tema', options: [['auto', 'El del ordenador'], ['claro', 'Claro'], ['oscuro', 'Oscuro']], common: true },
    { path: 'ui.theme', label: 'Color', options: [['electrico', 'Azul eléctrico'], ['cian', 'Cian'], ['hielo', 'Hielo'], ['propio', 'El que yo elija']], common: true },
    { path: 'ui.accent', label: 'Color propio', common: true },
    { path: 'ui.brightness', label: 'Brillo', common: true },
    { path: 'ui.opacity', label: 'Opacidad de los paneles', common: true },
    { path: 'ui.motion', label: 'Intensidad de las animaciones', common: true },
    { path: 'ui.scale', label: 'Escala', common: true },
    { path: 'ui.hologram', label: 'Holograma (apágalo para ahorrar gráfica)' },
    { path: 'ui.clock', label: 'Reloj' },
    { path: 'ui.dock', label: 'Mostrar dentro de JARVIS los programas que abre' },
  ],
}

export const at = (o: object, path: string) => path.split('.').reduce<unknown>((v, k) => (v as Record<string, unknown>)?.[k], o)
export const kindOf = (f: Field): 'choice' | 'range' | 'toggle' | 'color' | 'text' => {
  if (f.options) return 'choice'
  if (f.path === 'ui.accent') return 'color'
  return RANGES[f.path] ? 'range' : typeof at(defaults, f.path) === 'boolean' ? 'toggle' : 'text'
}
