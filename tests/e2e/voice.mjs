// A microphone playing a real voice, through the real Whisper and Piper. No AI engine is needed.
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { check, finish, launch, profile, root, step, until } from './app.mjs'

const media = join(root, 'out/e2e/media')
mkdirSync(media, { recursive: true })

/** One recording with every phrase at a known second. Piper is the one the app ships, without its randomness: some takes are misheard. */
function recording(lines, seconds) {
  const speech = join(root, 'resources/speech')
  const rate = 22050
  const phrase = join(media, 'frase.wav') // a file, because on Windows Piper spoils what it writes to its output
  const pcm = new Int16Array(rate * seconds).map(() => Math.random() * 20 - 10)
  for (const [at, text] of lines) {
    spawnSync(join(speech, 'piper', process.platform === 'win32' ? 'piper.exe' : 'piper'), ['--quiet', '--model', 'voices/es_MX-ald-medium.onnx', '--espeak_data', 'piper/espeak-ng-data', '--noise_scale', '0', '--noise_w', '0', '--output_file', phrase], { cwd: speech, input: `${text}\n` })
    const wav = new Uint8Array(readFileSync(phrase)).buffer
    pcm.set(new Int16Array(wav, 44, (wav.byteLength - 44) >> 1), at * rate)
  }
  const head = Buffer.alloc(44)
  head.write('RIFF'); head.writeUInt32LE(36 + pcm.byteLength, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16)
  head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22); head.writeUInt32LE(rate, 24); head.writeUInt32LE(rate * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34)
  head.write('data', 36); head.writeUInt32LE(pcm.byteLength, 40)
  const file = join(media, 'voz.wav')
  writeFileSync(file, Buffer.concat([head, Buffer.from(pcm.buffer)]))
  return file
}

const audio = recording([[3, 'Hoy he comido lentejas con mi hermana.'], [8, 'Yarvis, activa cámara.'], [17, 'Yarvis, ¿qué ves?'], [25, 'Yarvis.'], [28, 'Abre el panel de memoria.'], [34, 'Yarvis, desactiva cámara.']], 42)
const { page, errors, core, close } = await launch(profile(), ['--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${audio}%noloop`])
// Even if this machine has an AI engine, it must play no part here.
await core.call('settings:patch', { ai: { baseUrl: { ollama: 'http://127.0.0.1:9' } } })
const said = () => page.evaluate(() => document.querySelector('.chat')?.innerText ?? '')
const seen = new Set()
const watch = setInterval(() => page.evaluate(() => document.querySelector('.core-state').innerText).then((s) => seen.add(s), () => {}), 60)
const hears = (text, ms = 14_000) => until(async () => (await said()).includes(text), async () => `chat: ${(await said()).replace(/\n+/g, ' | ')}`, ms)

await step('ignora una conversación que no va con él', async () => {
  await page.waitForTimeout(6500)
  check((await said()) === '', `ha contestado: ${await said()}`)
})
await step('«Jarvis, activa cámara»', () => hears('Cámara activada. Reconocimiento de manos operativo.', 18_000))
await step('lo confirma por voz', () => until(() => seen.has('Hablando'), 'no ha hablado', 4000))
await step('«Jarvis, ¿qué ves?»: solo lo que detecta de verdad', () => hears('No detecto ninguna mano'))
await step('«Jarvis», pausa, y la orden sin repetir el nombre', () => hears('Panel Memoria abierto.'))
await step('«Jarvis, desactiva cámara»', async () => {
  await hears('Cámara desactivada.')
  check((await page.locator('.indicator', { hasText: 'Cámara' }).innerText()).includes('Apagada'), 'indicador')
})
await step('el núcleo ha pasado por sus estados reales', () => {
  for (const s of ['En espera', 'Escuchando', 'Transcribiendo', 'Hablando']) check(seen.has(s), `falta «${s}»: ${[...seen]}`)
})
await step('sin errores en la consola', () => {
  const real = errors.filter((e) => !e.startsWith('INFO: ')) // TensorFlow writes its notices to the error output
  check(!real.length, real.join('\n'))
})
clearInterval(watch)
await close()
finish()
