import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { Speech } from '../electron/voice/speech'
import { parseCommand, repair } from '../shared/commands'
import { defaults } from '../shared/settings'
import { afterWake } from '../shared/wake'
import { toWav } from '../src/voice/vad'

const dir = join(import.meta.dirname, '../resources/speech')

/** Piper speaks, Whisper listens: the real engines, no microphone. Needs `npm run setup`. */
describe.skipIf(!existsSync(join(dir, 'piper')))('motores de voz reales', () => {
  const settings = structuredClone(defaults.voice)
  const speech = new Speech(dir, () => settings, console.error)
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
