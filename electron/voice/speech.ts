import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { createServer } from 'node:net'
import { cpus } from 'node:os'
import { join } from 'node:path'
import type { Settings, SpeechStatus } from '../../shared/types'

const exe = (name: string) => (process.platform === 'win32' ? `${name}.exe` : name)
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
  private server?: { child: ChildProcess; url: string; model: string; ready: Promise<void> }

  constructor(private dir: string, private settings: () => Settings['voice'], private log: (m: string) => void) {}

  status(): SpeechStatus {
    const files = (sub: string, end: string) => (existsSync(join(this.dir, sub)) ? readdirSync(join(this.dir, sub)).filter((f) => f.endsWith(end)) : [])
    const models = files('models', '.bin')
    const voices = files('voices', '.onnx')
    return { stt: existsSync(join(this.dir, 'whisper', exe('whisper-server'))) && models.length > 0, tts: existsSync(join(this.dir, 'piper', exe('piper'))) && voices.length > 0, models, voices }
  }

  /** Keeps the model loaded in a loopback-only server; restarts it if it died or the model changed. */
  private async whisper(): Promise<string> {
    const { models, stt } = this.status()
    if (!stt) throw new Error('Falta el motor de reconocimiento de voz. Ejecuta npm run setup.')
    const model = models.includes(this.settings().sttModel) ? this.settings().sttModel : models[0]
    if (this.server && (this.server.model !== model || this.server.child.exitCode !== null)) this.stop()
    if (!this.server) {
      const port = await freePort()
      const threads = Math.max(2, Math.min(8, Math.floor(cpus().length / 2)))
      const child = spawn(join(this.dir, 'whisper', exe('whisper-server')), ['-m', `models/${model}`, '--host', '127.0.0.1', '--port', String(port), '-t', String(threads), '-sns'], { cwd: this.dir, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] })
      let tail = ''
      child.stderr!.setEncoding('utf8').on('data', (d) => (tail = (tail + d).slice(-500)))
      child.on('error', (e) => this.log(`Whisper: ${e.message}`))
      const url = `http://127.0.0.1:${port}`
      const ready = (async () => {
        for (let i = 0; i < 120; i++) {
          if (child.exitCode !== null || !child.pid) throw new Error(`Whisper no ha arrancado. ${tail}`)
          if (await fetch(url).then(() => true, () => false)) return
          await new Promise((r) => setTimeout(r, 250))
        }
        throw new Error('Whisper tarda demasiado en arrancar.')
      })()
      this.server = { child, url, model, ready }
    }
    const { url, ready } = this.server
    try {
      await ready
    } catch (e) {
      this.stop()
      throw e
    }
    return url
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
    if (!res.ok) throw new Error(`Whisper ha respondido ${res.status}.`)
    const { text = '' } = (await res.json()) as { text?: string }
    return text.replace(/\[[^\]]*\]|\([^)]*\)/g, '').replace(/\s+/g, ' ').trim()
  }

  async synthesize(text: string): Promise<ArrayBuffer> {
    const { voices, tts } = this.status()
    if (!tts) throw new Error('Falta el motor de voz. Ejecuta npm run setup.')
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
    if (code !== 0 || wav.length < 100) throw new Error(`Piper ha fallado (${code}). ${err}`)
    return new Uint8Array(wav).buffer
  }

  stop(): void {
    this.server?.child.kill()
    this.server = undefined
  }
}
