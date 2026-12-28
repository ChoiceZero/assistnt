import { afterWake, isEcho } from '../shared/wake'
import { repair } from '../shared/commands'
import { fold } from '../shared/text'
import { setLanguage, t, texts } from '../shared/i18n'
import { GESTURES, MODES, PANELS, type DeepPartial, type HostFunction, type MainEvent, type Mode, type PanelId, type PhoneScreen, type Settings, type UiCommand } from '../shared/types'
import { call, connect, host } from './bridge'
import { applyGesture, toScreen } from './gestures/controller'
import { GestureEngine } from './gestures/engine'
import { activePanel, closePanel, closePanels, openPanel, restorePanels } from './panels'
import { remember } from './report'
import { errorText, get, live, set, type Message } from './store'
import { CameraManager } from './vision/camera'
import { HandTrackingService } from './vision/hands'
import { LandmarkProcessor, type RawHand } from './vision/landmarks'
import { Mic } from './voice/mic'
import { Player } from './voice/player'
import { toWav, Vad } from './voice/vad'

const mic = new Mic()
const vad = new Vad(get().settings.voice)
export const player = new Player(async (text) => Uint8Array.fromBase64(await call('speech:synthesize', text)).buffer)
export const camera = new CameraManager((state, error) => {
  set({ camera: state, cameraError: error })
  if (state === 'ERROR' || state === 'DISABLED') stopHands()
})
export const tracker = new HandTrackingService()
const landmarks = new LandmarkProcessor(get().settings.gestures)
const engine = new GestureEngine(get().settings.gestures)

export const report = (where: string, e: unknown) => {
  remember(e)
  void call('log:error', `${where}: ${(e as Error)?.stack ?? e}`.slice(0, 4000)).catch(() => {})
}
window.addEventListener('error', (e) => report('Error', e.error ?? e.message))
window.addEventListener('unhandledrejection', (e) => report('Promesa', e.reason))

let failTimer = 0
export function fail(text: string): void {
  set({ failed: true })
  add({ from: 'jarvis', text, status: 'error' })
  clearTimeout(failTimer)
  failTimer = window.setTimeout(() => set({ failed: false }), 4000)
}

let messageId = 0
function add(m: Omit<Message, 'id'>): number {
  const messages = [...get().messages, { id: ++messageId, ...m }].slice(-200)
  // Pictures weigh megabytes: only the last ten stay.
  const old = messages.filter((x) => x.image).slice(0, -10)
  set({ messages: messages.map((x) => (old.includes(x) ? { ...x, image: undefined } : x)) })
  return messageId
}

// --- Settings -----------------------------------------------------------------------------------

export const patch = (p: DeepPartial<Settings>) => call('settings:patch', p).catch((e) => fail(errorText(e)))
export const setMode = (mode: Mode) => patch({ mode }).then(() => applyMode(mode)).catch((e) => fail(errorText(e)))

/** Reads again what this computer has and tells the core. */
export async function refreshHost(): Promise<void> {
  const state = await host.state()
  try {
    if (get().infra.state === 'online') await host.sync()
  } finally {
    set({ host: state }) // last: the panels ask the core again when this changes
  }
}

let aiAsked = 0
export async function refreshAi(): Promise<void> {
  const mine = ++aiAsked
  const ai = await call('ai:status')
  if (mine === aiAsked) set({ ai })
}

export const refreshSpeech = async (): Promise<void> => set({ speech: await call('speech:status') })

const sameAudio = (a: Settings, b: Settings) => a.voice.micEnabled === b.voice.micEnabled && a.voice.micId === b.voice.micId && (a.mode === 'privacidad') === (b.mode === 'privacidad')

/** A Linux without a language says «C», which no date nor translation understands. */
const SYSTEM = navigator.language.length > 1 ? navigator.language : 'es-ES'
export function applyLanguage(): void {
  const language = setLanguage(get().settings.ui.language, SYSTEM)
  document.documentElement.lang = language
  set({ language })
}

function applySettings(next: Settings, first = false): void {
  const old = get().settings
  set({ settings: next })
  localStorage.setItem('ui', JSON.stringify(next.ui))
  applyLanguage()
  vad.options = next.voice
  player.volume = next.voice.volume
  landmarks.options = next.gestures
  engine.config = next.gestures
  if (first || !sameAudio(old, next)) void syncMic()
  if (next.mode === 'silencioso') player.stop()
  // Here and not where it is chosen: the mode can also change from the settings or from a terminal.
  if (next.mode === 'privacidad' && (first || old.mode !== next.mode)) cameraOff()
  if (first || JSON.stringify(old.ai) !== JSON.stringify(next.ai)) void refreshAi().catch(() => {})
  if (old.gestures.confidence !== next.gestures.confidence && tracker.running) void startHands().catch((e) => fail(errorText(e)))
}

// --- Voice --------------------------------------------------------------------------------------

let awaitTimer = 0
function awaitCommand(on: boolean): void {
  clearTimeout(awaitTimer)
  set({ awaiting: on })
  // The clock only runs in silence: a long phrase is not cut off.
  if (on) awaitTimer = window.setTimeout(() => (get().hearing || get().transcribing ? awaitCommand(true) : awaitCommand(false)), get().settings.voice.awaitMs)
}

async function syncMic(): Promise<void> {
  const { voice, mode } = get().settings
  vad.reset()
  set({ hearing: false })
  // Before the first screen has said why, nobody is asked for a microphone.
  if (!voice.micEnabled || mode === 'privacidad' || get().setup) {
    mic.stop()
    awaitCommand(false)
    live.level = 0
    return set({ mic: 'off', micError: '' })
  }
  try {
    const started = await mic.start(voice.micId, onFrame, () => {
      mic.stop()
      set({ mic: 'error', micError: t`El micrófono se ha desconectado.`, hearing: false })
    })
    if (started) set({ mic: 'on', micError: '' })
  } catch (e) {
    mic.stop()
    const { name, message } = e as Error
    set({ mic: 'error', micError: name === 'NotAllowedError' ? t`No tengo permiso para usar el micrófono. Puedes darlo en el panel Tus datos.` : name === 'NotFoundError' ? t`No hay ningún micrófono conectado.` : message })
  }
}

/** The orders to stop, which are obeyed at any moment. */
const STOP = /^(para|parate|silencio|callate|basta|detente|stop|quiet|silence|enough|gelditu|isildu|isilik|nahikoa|cala|calate|abonda|atura|atura't|calla|silenci|prou|(para|deten) (la )?rutina.*)$/
const stops = (text: string) => STOP.test(fold(text).replace(/^[\s¡]+|[\s.!]+$/g, ''))

let paused = false
/** The question on screen when the current phrase began: a phrase only answers a question it could have heard. */
let asked: number | undefined
function onFrame(frame: Float32Array): void {
  const s = get()
  if (s.speaking && !s.settings.voice.interrupt) return vad.reset(), set({ hearing: false })
  const event = vad.push(frame, s.speaking)
  live.level = Math.max(0, Math.min(1, (vad.level + 60) / 45))
  if (!event) return
  if (event.type === 'start') {
    asked = s.confirm?.id
    // Go quiet at once; if it turns out to be noise or our own echo, carry on from the same point.
    if (s.speaking) {
      paused = true
      player.pause()
    }
    return set({ hearing: true })
  }
  set({ hearing: false })
  const interrupted = paused
  paused = false
  // Without the wake word enabled, nothing is even transcribed unless the user pressed the button.
  if (!interrupted && !s.settings.voice.wakeEnabled && !s.awaiting && !s.confirm && !s.countdown) return
  void understand(event.audio, interrupted, asked)
}

async function understand(audio: Float32Array, interrupted: boolean, question: number | undefined): Promise<void> {
  set({ transcribing: true })
  let text = ''
  try {
    text = await call('speech:transcribe', new Uint8Array(toWav(audio)).toBase64())
  } catch (e) {
    fail(errorText(e))
  } finally {
    set({ transcribing: false })
  }
  const s = get()
  if (s.mic !== 'on') return
  const command = afterWake(text, s.settings.voice.wakeWord)
  const stop = stops(command ?? text)
  if (interrupted) {
    if (!/[\p{L}]{2}/u.test(text) || (command === null && !stop && isEcho(text, player.spoken))) return player.resume()
    player.stop()
  }
  if (s.confirm) {
    const answer = /^\W*(si|claro|adelante|confirmo|hazlo|vale|de acuerdo|yes|yeah|ok|okay|sure|go ahead|do it|bai|aurrera|ados|sim|adiante|d'acord|endavant|no|non|ez|cancela|cancel|dejalo|deixao|utzi)\b/.exec(fold(command ?? text))?.[1]
    if (answer) return s.confirm.id === question && s.settings.supervision.voiceAnswers ? answerConfirm(!/^(no|non|ez|cancela|cancel|dejalo|deixao|utzi)$/.test(answer)) : undefined
  }
  if (!interrupted && !s.awaiting && command === null && !(stop && s.countdown)) return // not for us: forgotten
  set({ heard: text })
  if (command === '') {
    chime()
    return awaitCommand(true)
  }
  const order = repair(command ?? text)
  if (!/[\p{L}\p{N}]/u.test(order)) return
  awaitCommand(false)
  await submit(order)
}

export async function endSetup(): Promise<void> {
  await call('setup:done')
  set({ setup: false })
  await syncMic()
}

function chime(): void {
  const { mode, voice } = get().settings
  if (mode !== 'silencioso' && voice.chime) player.chime()
}

/** The microphone button: speak without the wake word. */
export async function listen(): Promise<void> {
  if (get().settings.mode === 'privacidad') return fail(t`El modo privacidad tiene el micrófono apagado.`)
  player.stop()
  if (!get().settings.voice.micEnabled) await patch({ voice: { micEnabled: true } })
  if (get().mic === 'error') await syncMic()
  awaitCommand(!get().awaiting)
}

export function stopTalking(): void {
  player.stop()
  void call('assistant:cancel').catch(() => {})
  void host.cancelAgents()
}

let turn = 0
export async function submit(text: string): Promise<void> {
  const clean = text.trim()
  if (!clean) return
  const mine = ++turn
  player.stop()
  add({ from: 'user', text: clean })
  if (stops(clean)) return stopTalking()
  try {
    const reply = await call('assistant:send', clean)
    if (mine !== turn || !reply.text) return
    if (reply.error) fail(reply.text)
    else add({ from: 'jarvis', text: reply.text })
    await say(reply.speech ?? reply.text)
    if (reply.expectReply && mine === turn && get().mic === 'on') awaitCommand(true)
  } catch (e) {
    fail(errorText(e))
  }
}

/** With 0, a new conversation. What was running in the other one stops. */
export async function openThread(id: number): Promise<void> {
  turn++
  player.stop()
  await call('threads:open', id)
}

async function say(text: string): Promise<void> {
  if (get().settings.mode !== 'silencioso' && get().speech?.tts) await player.speak(text)
}

// --- Camera and hands -----------------------------------------------------------------------------

function onHands(raw: RawHand[], now: number): void {
  const { settings: s, handCount } = get()
  live.aspect = camera.video.videoWidth / Math.max(1, camera.video.videoHeight)
  live.hands = landmarks.process(raw, live.aspect, now)
  const events = engine.update(live.hands, now)
  if (live.hands.length !== handCount || engine.current !== get().gesture) set({ handCount: live.hands.length, gesture: engine.current })
  if (s.mode === 'vision') return // recognise only, do not control
  const { lead } = engine
  if (lead) live.cursor = { x: toScreen(lead.tip.x), y: toScreen(lead.tip.y), seen: now, pinched: engine.current === 'PINCH' }
  events.forEach(applyGesture)
}

function stopHands(): void {
  tracker.stop()
  landmarks.reset()
  engine.reset().forEach(applyGesture)
  live.hands = []
  live.cursor = { ...live.cursor, seen: 0, pinched: false }
  set({ hands: false, handCount: 0, gesture: null })
}

async function startHands(): Promise<void> {
  const { gestures, camera: c } = get().settings
  stopHands()
  if (get().camera !== 'ACTIVE' || !gestures.enabled) return // turned off meanwhile
  const started = await tracker.start(camera.video, { confidence: gestures.confidence, fps: c.fps }, onHands, (m) => {
    stopHands()
    fail(t`El reconocimiento de manos se ha detenido: ${m}`)
  })
  if (started) set({ hands: true })
}

const handsStopped = () => t`El reconocimiento de manos se ha detenido antes de arrancar.`

export async function cameraOn(): Promise<string> {
  const s = get().settings
  if (s.mode === 'privacidad') throw new Error(t`El modo privacidad está activo. Cambia de modo para usar la cámara.`)
  if (get().camera === 'ACTIVE') return t`La cámara ya está activada.`
  await camera.start(s.camera)
  openPanel('camara')
  if (!get().settings.gestures.enabled) return t`Cámara activada. El reconocimiento de manos está desactivado.`
  try {
    await startHands()
    return get().hands ? t`Cámara activada. Reconocimiento de manos operativo.` : handsStopped()
  } catch (e) {
    report('MediaPipe', e)
    return t`Cámara activada, pero el reconocimiento de manos no ha arrancado: ${errorText(e)}`
  }
}

export function cameraOff(): string {
  if (get().camera === 'DISABLED') return t`La cámara ya estaba desactivada.`
  stopHands()
  camera.stop()
  return t`Cámara desactivada.`
}

export async function handsOn(): Promise<string> {
  if (get().camera !== 'ACTIVE') throw new Error(t`La cámara está apagada. Di primero «activa cámara».`)
  await patch({ gestures: { enabled: true } })
  if (!tracker.running) await startHands()
  return get().hands ? t`Reconocimiento de manos operativo.` : handsStopped()
}
export async function handsOff(): Promise<string> {
  await patch({ gestures: { enabled: false } })
  stopHands()
  return t`Reconocimiento de manos desactivado.`
}

const CAMERA_TEXT = texts({ DISABLED: 'La cámara está apagada.', REQUESTING_PERMISSION: 'La cámara está pidiendo permiso.', INITIALIZING: 'La cámara se está iniciando.', ACTIVE: 'La cámara está activa.', STOPPING: 'La cámara se está apagando.', ERROR: 'La cámara ha fallado.' })
function describe(): string {
  const s = get()
  if (s.camera !== 'ACTIVE') return t`La cámara está apagada, así que no veo nada.`
  if (!s.hands) return t`La cámara está activa, pero el reconocimiento de manos no. No puedo decir qué hay en la imagen.`
  if (!live.hands.length) return t`No detecto ninguna mano. Solo reconozco manos, no objetos ni personas.`
  const hands = live.hands.map((h) => h.side === 'left' ? t`la mano izquierda, con un ${Math.round(h.score * 100)} por ciento de confianza` : t`la mano derecha, con un ${Math.round(h.score * 100)} por ciento de confianza`)
  return `${t`Detecto ${hands.join(', ')}.`}${s.gesture ? ` ${t`Gesto: ${GESTURES[s.gesture].toLowerCase()}.`}` : ''}`
}

async function applyMode(mode: Mode): Promise<string> {
  if (mode === 'privacidad') {
    cameraOff()
    return t`Modo privacidad. Cámara y micrófono apagados.`
  }
  if (mode === 'vision' || mode === 'holografico') return `${t`Modo ${MODES[mode].toLowerCase()}.`} ${get().camera === 'ACTIVE' ? t`La cámara ya estaba activa.` : await cameraOn()}`
  return t`Modo ${MODES[mode].toLowerCase()}.`
}

// --- Requests from the core -----------------------------------------------------------------------

export function answerConfirm(yes: boolean): void {
  const c = get().confirm
  if (!c) return
  set({ confirm: null })
  void call('ui:result', c.id, true, yes ? 'yes' : 'no').catch(() => {})
}

export async function restartServer(): Promise<void> {
  await host.stopInfra()
  await start()
}
export async function quitAll(): Promise<void> {
  await host.stopInfra()
  await host.quit()
}
const SPOKEN: Record<string, string> = texts({ reiniciar: 'Reinicio el servidor. Vuelvo en un momento.', parar: 'Paro el servidor. Para arrancarlo, usa el botón de la pantalla.', cerrar: 'Hasta luego.', 'cerrar todo': 'Hasta luego.' })
const SERVER: Record<string, () => Promise<void>> = { reiniciar: restartServer, parar: host.stopInfra, cerrar: host.quit, 'cerrar todo': quitAll }
/** The voice comes from the server, so the answer has to be heard before stopping it. */
async function afterSpeaking(): Promise<void> {
  await pause(2500)
  for (let left = 40; left && (get().thinking || get().speaking); left--) await pause(250)
}

/** The last request to an agent acting as the brain. */
let chatting = 0
const commands: Record<Exclude<UiCommand, 'confirm'>, (arg: string, id: number) => string | Promise<string>> = {
  camera_on: cameraOn,
  camera_off: cameraOff,
  camera_status: () => `${CAMERA_TEXT[get().camera]}${get().hands ? ` ${t`Reconocimiento de manos operativo.`}` : ''}${get().cameraError ? ` ${get().cameraError}` : ''}`,
  hands_on: handsOn,
  hands_off: handsOff,
  describe_view: describe,
  open_panel: (id) => (openPanel(id as PanelId), t`Panel ${PANELS[id as PanelId]} abierto.`),
  close_panel: (arg) => {
    const id = (arg || activePanel()) as PanelId | undefined
    if (!id || !get().panels[id].open) throw new Error(t`No hay ningún panel abierto que cerrar.`)
    closePanel(id)
    return t`Panel ${PANELS[id]} cerrado.`
  },
  close_panels: () => (closePanels(), t`Hecho.`),
  apply_mode: (mode) => applyMode(mode as Mode),
  server: (action) => {
    void afterSpeaking().then(SERVER[action]).catch((e) => fail(errorText(e)))
    return SPOKEN[action]
  },
  host: async (request, id) => {
    const { fn, args } = JSON.parse(request) as { fn: HostFunction; args: Record<string, string> }
    if (fn === 'agent_chat') chatting = id
    const result = await host.act(fn, args)
    if (fn === 'save_image') add({ from: 'jarvis', text: t`Imagen creada`, image: picture(args.data) })
    if (fn !== 'phone_look') return result
    // The user sees the picture; the core only needs what is written on it.
    const { elements, image } = JSON.parse(result) as PhoneScreen
    add({ from: 'jarvis', text: t`Pantalla del teléfono`, image: picture(image) })
    return JSON.stringify({ elements })
  },
}

/** Base64 tells the format in its first letters. */
export const picture = (data: string) => `data:image/${data.startsWith('/9j') ? 'jpeg' : data.startsWith('UklG') ? 'webp' : 'png'};base64,${data}`

const actions = new Map<number, number>()
let confirmTimer = 0
function onEvent(e: MainEvent): void {
  switch (e.type) {
    case 'settings':
      return applySettings(e.settings)
    case 'notice':
      return void add({ from: 'jarvis', text: e.text, status: 'error' })
    case 'dismiss':
      if (e.id === chatting) void host.cancelChat().catch(() => {})
      return void (get().confirm?.id === e.id && set({ confirm: null }))
    case 'thinking':
      return set({ thinking: e.on })
    case 'memory':
      return set({ memoryVersion: get().memoryVersion + 1 })
    case 'thread':
      return set({ messages: e.messages.slice(-200).map((m) => ({ id: ++messageId, from: m.role === 'user' ? 'user' : 'jarvis', text: m.content })), heard: '' })
    case 'threads':
      return set({ threadsVersion: get().threadsVersion + 1 })
    case 'skills':
      return set({ skillsVersion: get().skillsVersion + 1 })
    case 'routines':
      return set({ routinesVersion: get().routinesVersion + 1 })
    case 'routine': {
      const { text, speech, error } = e.reply
      if (error) fail(text)
      else add({ from: 'jarvis', text })
      if (get().settings.routines.speak) void say(speech ?? text)
      return
    }
    case 'pull':
      if (e.error) fail(t`No se ha podido descargar ${e.model}: ${e.error}`)
      if (e.done) void Promise.all([refreshAi(), refreshSpeech()]).catch(() => {})
      return set({ pull: e.done ? null : e })
    case 'tool': {
      if (e.status === 'running') {
        actions.set(e.id, add({ from: 'action', text: e.say, status: 'running' }))
        return set({ executing: get().executing + 1 })
      }
      const id = actions.get(e.id)
      actions.delete(e.id)
      return set({ executing: Math.max(0, get().executing - 1), messages: get().messages.map((m) => (m.id === id ? { ...m, status: e.status as 'ok' | 'error' } : m)) })
    }
    case 'command': {
      if (e.name === 'confirm') {
        if (get().confirm) answerConfirm(false)
        set({ confirm: { id: e.id, question: e.arg } })
        // No answer means no. Shorter than the core waits.
        clearTimeout(confirmTimer) // a restarted core counts from one again
        confirmTimer = window.setTimeout(() => get().confirm?.id === e.id && answerConfirm(false), get().settings.supervision.waitS * 1000)
        void say(e.arg.length > 300 ? `${e.arg.slice(0, 200)}... ${t`El texto completo está en pantalla. ¿Lo autorizas?`}` : e.arg)
        return
      }
      const run = commands[e.name]
      // A core that has started again counts from one: an answer from before would be taken for another.
      const link = starting
      const answer = async (ok: boolean, value: string) => void (link === starting && await call('ui:result', e.id, ok, value))
      void (async () => run(e.arg, e.id))().then((value) => answer(true, value), (error) => answer(false, errorText(error))).catch(() => {}) // disconnected meanwhile: the core has already given up
    }
  }
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms))
let first = true
let starting = 0

/** Connects, starting the containers if they are not running. With `again`, the connection has dropped: if they were stopped on purpose, they stay so. */
export async function start(again = false): Promise<void> {
  const mine = ++starting
  if (!again || get().infra.state !== 'stopped') set({ infra: { state: 'starting', detail: t`Conectando...` } })
  const attempt = () => connect(onEvent, () => {
    // Nothing that was in progress will finish.
    set({ thinking: false, executing: 0, transcribing: false, confirm: null, pull: null, ai: null })
    void start(true)
  }, () => mine === starting)
  try {
    try {
      await attempt()
    } catch {
      if (mine !== starting) return // somebody has asked to start meanwhile
      const wanted = await host.startInfra(again, (detail) => set({ infra: { state: 'starting', detail } }))
      if (!wanted) return void (mine === starting && set({ infra: { state: 'stopped', detail: t`El servidor está parado.` } }))
      for (let left = 30; ; left--) {
        if (mine !== starting) return // or it would take the place of the connection that is in use
        try {
          await attempt()
          break
        } catch (e) {
          if (!left) throw e
          await pause(1000)
        }
      }
    }
    await call('app:hello', Intl.DateTimeFormat().resolvedOptions().timeZone, SYSTEM)
    set({ infra: { state: 'online', detail: '' }, speech: await call('speech:status') })
    if (first) set({ setup: await call('setup:pending') })
    void host.findPrograms().catch(() => {}) // slow on some computers, and nothing waits for it
    applySettings(await call('settings:get'), true)
    if (first) restorePanels()
    if (first) await call('app:opened')
    if (first && get().settings.updates.check) void call('updates:list', 'daily').then(({ newer }) => newer && add({ from: 'jarvis', text: t`Hay una versión nueva de JARVIS, la ${newer}. Está en el panel Acerca de.` }), () => {})
    first = false
  } catch (e) {
    if (mine === starting) set({ infra: { state: 'error', detail: errorText(e) } })
  }
}

let booted = false
export async function boot(): Promise<void> {
  if (booted) return
  booted = true
  player.onChange = (speaking) => set({ speaking })
  player.onError = (e) => fail(t`No puedo hablar: ${errorText(e)}`)
  // Notice the AI engine starting or stopping without the user asking.
  setInterval(() => get().infra.state === 'stopped' && void start(true), 5000) // somebody may start it from a terminal
  setInterval(() => document.visibilityState === 'visible' && get().infra.state === 'online' && !get().thinking && void refreshAi().catch(() => {}), 15_000)
  await refreshHost()
  await start()
}
