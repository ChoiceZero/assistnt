import { existsSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { Speech } from '../core/voice/speech'
import { parseCommand, repair } from '../shared/commands'
import { defaults } from '../shared/settings'
import { afterWake } from '../shared/wake'
import { toWav } from '../src/voice/vad'

const dir = join(import.meta.dirname, '../resources/speech')

/** Piper speaks, Whisper listens: the real engines, no microphone. Needs `npm run setup`. */
describe.skipIf(!existsSync(join(dir, 'piper')))('motores de voz reales', () => {
  const settings = structuredClone(defaults.voice)
  let key: string | undefined
  const notices: string[] = []
  const speech = new Speech(dir, () => settings, () => key, (m) => notices.push(m), console.error)
  afterAll(() => speech.stop())

  /** Piper's 22 kHz to the 16 kHz the microphone delivers. */
  function resample(wav: ArrayBuffer): Float32Array {
    const v = new DataView(wav)
    const rate = v.getUint32(24, true)
    const pcm = new Int16Array(wav.slice(44, wav.byteLength - (wav.byteLength % 2)))
    return Float32Array.from({ length: Math.floor((pcm.length * 16000) / rate) }, (_, i) => {
      const at = (i * rate) / 16000
      const a = pcm[Math.floor(at)]
      return (a + ((pcm[Math.floor(at) + 1] ?? a) - a) * (at % 1)) / 32768
    })
  }
  const hear = async (text: string) => speech.transcribe(toWav(resample(await speech.synthesize(text))))

  it('ElevenLabs es opcional: usa la clave y, si falla, avisa una vez y sigue con Piper', async () => {
    let status = 200
    const seen: string[] = []
    const server = createServer((req, res) => (seen.push(`${req.url} ${req.headers['xi-api-key']}`), res.writeHead(status).end('mp3')))
    await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
    speech.eleven = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    Object.assign(settings, { engine: 'elevenlabs', elevenVoice: 'v/1' })
    key = 'k'
    expect(Buffer.from(await speech.synthesize('Hola')).toString()).toBe('mp3')
    expect(seen).toEqual(['/v1/text-to-speech/v%2F1?output_format=mp3_44100_128 k'])
    status = 401
    for (let i = 0; i < 2; i++) expect(Buffer.from(await speech.synthesize('Hola')).toString('latin1', 0, 4)).toBe('RIFF')
    expect(notices).toEqual(['ElevenLabs no está disponible: la clave no es válida. Uso la voz local.'])
    settings.engine = 'piper'
    server.close()
  })
  it('encuentra motores, modelos y voces', () => expect(speech.status()).toMatchObject({ stt: true, tts: true, voices: { length: 2 } }))
  // Piper never says a phrase the same way twice, so one bad take is allowed.
  it.each([
    ['Yarvis, activa cámara.', 'camera_on'],
    ['Yarvis, desactiva cámara.', 'camera_off'],
    ['Yarvis, abre la calculadora.', 'open_app'],
    ['Yarvis, ¿qué tiempo hace dentro de mi ordenador?', 'system_info'],
  ])('entiende «%s»', { retry: 1 }, async (text, tool) => {
    const command = afterWake(await hear(text), 'jarvis')
    expect(command).not.toBeNull()
    expect(parseCommand(repair(command!))).toMatchObject({ tool })
  })
  it('varias frases a la vez comparten un solo arranque', async () => {
    speech.stop()
    const wav = toWav(new Float32Array(16000))
    expect(await Promise.all([speech.transcribe(wav), speech.transcribe(wav)])).toHaveLength(2)
  })
  it('no se activa con una frase cualquiera', async () => expect(afterWake(await hear('Hoy he comido lentejas con mi hermana.'), 'jarvis')).toBeNull())
  it('cambia de voz y de velocidad', async () => {
    const phrase = 'Buenas tardes, señor. Todos los sistemas funcionan con normalidad y no hay tareas pendientes.'
    const normal = await speech.synthesize(phrase)
    settings.rate = 1.6
    expect((await speech.synthesize(phrase)).byteLength).toBeLessThan(normal.byteLength * 0.85)
    settings.voice = 'es_MX-ald-medium.onnx'
    expect((await speech.synthesize('Buenas tardes, señor.')).byteLength).toBeGreaterThan(1000)
  })
})
