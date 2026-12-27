import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { createServer } from 'node:net'
import { cpus } from 'node:os'
import { join } from 'node:path'
import { t } from '../../shared/i18n'
import type { Settings, SpeechStatus } from '../../shared/types'

const exe = (name: string) => (process.platform === 'win32' ? `${name}.exe` : name)
interface Whisper { model: string; url: Promise<string>; child?: ChildProcess }
const dead = (c: ChildProcess) => c.exitCode !== null || c.signalCode !== null
const freePort = () => new Promise<number>((resolve, reject) => {
  const s = createServer().on('error', reject).listen(0, '127.0.0.1', () => {
    const { port } = s.address() as { port: number }
    s.close(() => resolve(port))
  })
})

/**
 * Whisper.cpp and Piper. Both run with relative paths from the engines folder because neither copes with
 * accents in absolute paths on Windows (C:\Users\José).
 */
export class Speech {
  private server?: Whisper

  /** Replaced only by the tests. */
  eleven = 'https://api.elevenlabs.io'
  private warned = ''

  constructor(
    private dir: string, private settings: () => Settings['voice'], private elevenKey: () => string | undefined,
    private notice: (m: string) => void, private log: (m: string) => void,
  ) {}

  status(): SpeechStatus {
    const files = (sub: string, end: string) => (existsSync(join(this.dir, sub)) ? readdirSync(join(this.dir, sub)).filter((f) => f.endsWith(end)) : [])
    const models = files('models', '.bin')
    const voices = files('voices', '.onnx')
    return { stt: existsSync(join(this.dir, 'whisper', exe('whisper-server'))) && models.length > 0, tts: existsSync(join(this.dir, 'piper', exe('piper'))) && voices.length > 0, models, voices }
  }

  /** Keeps the model loaded in a loopback-only server; restarts it if it died or the model changed. */
  private whisper(): Promise<string> {
    const { models, stt } = this.status()
    if (!stt) throw new Error(t`Falta el motor de reconocimiento de voz. Reconstruye la infraestructura.`)
    const model = models.includes(this.settings().sttModel) ? this.settings().sttModel : models[0]
    if (this.server && (this.server.model !== model || (this.server.child && dead(this.server.child)))) this.stop()
    if (!this.server) {
      // Stored before anything is awaited, so whoever asks meanwhile waits for this same start.
      const server: Whisper = { model, url: Promise.resolve('') }
      this.server = server
      server.url = this.launch(server).catch((e) => {
        server.child?.kill()
        if (this.server === server) this.server = undefined
        throw e
      })
    }
    return this.server.url
  }

  private async launch(server: Whisper): Promise<string> {
    const port = await freePort()
    const threads = Math.max(2, Math.min(8, Math.floor(cpus().length / 2)))
    if (this.server !== server) throw new Error(t`Whisper se ha detenido.`)
    const child = (server.child = spawn(join(this.dir, 'whisper', exe('whisper-server')), ['-m', `models/${server.model}`, '--host', '127.0.0.1', '--port', String(port), '-t', String(threads), '-sns'], { cwd: this.dir, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] }))
    let tail = ''
    child.stderr!.setEncoding('utf8').on('data', (d) => (tail = (tail + d).slice(-500)))
    child.on('error', (e) => this.log(`Whisper: ${e.message}`))
    const url = `http://127.0.0.1:${port}`
    for (let i = 0; i < 120; i++) {
      if (dead(child) || !child.pid) throw new Error(t`Whisper no ha arrancado. ${tail}`)
      if (await fetch(url).then(() => true, () => false)) return url
      await new Promise((r) => setTimeout(r, 250))
    }
    throw new Error(t`Whisper tarda demasiado en arrancar.`)
  }

  async transcribe(wav: ArrayBuffer): Promise<string> {
    const url = await this.whisper()
    const { wakeWord, language } = this.settings()
    const name = wakeWord.toUpperCase()
    const form = new FormData()
    form.set('file', new Blob([wav], { type: 'audio/wav' }), 'audio.wav')
    form.set('response_format', 'json')
    form.set('temperature', '0.0')
    form.set('language', language)
    // Primes the name mid-sentence. Priming with only the name makes Whisper assume it was already said and drop it.
    if (language === 'es') form.set('prompt', `El asistente se llama ${name}. Órdenes: ${name}, activa cámara. ${name}, desactiva cámara. ${name}, abre la calculadora. ¿Qué ves?`)
    const res = await fetch(`${url}/inference`, { method: 'POST', body: form, signal: AbortSignal.timeout(60_000) })
    if (!res.ok) throw new Error(t`Whisper ha respondido ${res.status}.`)
    const { text = '' } = (await res.json()) as { text?: string }
    return text.replace(/\[[^\]]*\]|\([^)]*\)/g, '').replace(/\s+/g, ' ').trim()
  }

  private async askEleven(path: string, body?: unknown): Promise<Response> {
    const key = this.elevenKey()
    if (!key) throw new Error(t`falta la clave`)
    const res = await fetch(`${this.eleven}${path}`, {
      method: body ? 'POST' : 'GET', headers: { 'xi-api-key': key, 'content-type': 'application/json' }, signal: AbortSignal.timeout(20_000),
      ...(body ? { body: JSON.stringify(body) } : {}),
    })
    if (!res.ok) throw new Error(res.status === 401 ? t`la clave no es válida` : t`ha respondido ${res.status}`)
    return res
  }
  async voices(): Promise<{ id: string; name: string }[]> {
    const { voices } = (await (await this.askEleven('/v1/voices')).json()) as { voices: { voice_id: string; name: string }[] }
    return voices.map((v) => ({ id: v.voice_id, name: v.name }))
  }

  /** WAV from Piper or MP3 from ElevenLabs. If ElevenLabs fails, JARVIS says so once and goes on with Piper. */
  async synthesize(text: string): Promise<ArrayBuffer> {
    const { engine, elevenVoice, rate } = this.settings()
    if (engine === 'elevenlabs') {
      try {
        if (!elevenVoice) throw new Error(t`falta elegir una voz`)
        const res = await this.askEleven(`/v1/text-to-speech/${encodeURIComponent(elevenVoice)}?output_format=mp3_44100_128`, {
          text, model_id: 'eleven_flash_v2_5', voice_settings: { speed: Math.min(1.2, Math.max(0.7, rate)) },
        })
        this.warned = ''
        return await res.arrayBuffer()
      } catch (e) {
        const why = t`ElevenLabs no está disponible: ${(e as Error).message}. Uso la voz local.`
        if (why !== this.warned) this.notice(why)
        this.warned = why
      }
    }
    return this.piper(text)
  }

  private async piper(text: string): Promise<ArrayBuffer> {
    const { voices, tts } = this.status()
    if (!tts) throw new Error(t`Falta el motor de voz. Reconstruye la infraestructura.`)
    const { voice, rate } = this.settings()
    const child = spawn(join(this.dir, 'piper', exe('piper')), [
      '--quiet', '--model', `voices/${voices.includes(voice) ? voice : voices[0]}`, '--espeak_data', 'piper/espeak-ng-data',
      '--length_scale', (1 / rate).toFixed(2), '--sentence_silence', '0.1', '--output_file', '-',
    ], { cwd: this.dir, windowsHide: true })
    const chunks: Buffer[] = []
    let err = ''
    child.stdout.on('data', (d) => chunks.push(d))
    child.stderr.on('data', (d) => (err = (err + d).slice(-500)))
    child.stdin.on('error', () => {})
    child.stdin.end(`${text.replace(/\s+/g, ' ')}\n`)
    const timer = setTimeout(() => child.kill(), 30_000)
    const code = await new Promise<number | null>((resolve, reject) => child.on('close', resolve).on('error', reject)).finally(() => clearTimeout(timer))
    const wav = Buffer.concat(chunks)
    if (code !== 0 || wav.length < 100) throw new Error(t`Piper ha fallado (${code}). ${err}`)
    return new Uint8Array(wav).buffer
  }

  stop(): void {
    this.server?.child?.kill()
    this.server = undefined
  }
}
