// Downloads the local engines once, at build time, so the installed app never needs to.
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dirname, '..')
const speech = join(root, 'resources/speech')
const pub = join(root, 'resources/public')
const win = process.platform === 'win32'
if (!win && !(process.platform === 'linux' && process.arch === 'x64')) {
  throw new Error('Los motores de voz solo están preparados para Windows x64 y Linux x64 (desarrollo).')
}

const whisper = 'https://github.com/ggml-org/whisper.cpp/releases/download/b5907/'
const piper = 'https://github.com/rhasspy/piper/releases/download/2023.11.14-2/'
const voices = 'https://huggingface.co/rhasspy/piper-voices/resolve/v1.0.0/es/'

/** [url, sha256, destination, unpack folder name inside the archive] */
const files = [
  win
    ? [whisper + 'whisper-bin-x64.zip', 'ecca07b277d943e9b9f4712856a144b857271a6b333104e511e1988e80db582b', join(speech, 'whisper'), 'Release']
    : [whisper + 'whisper-bin-ubuntu-x64.tar.gz', 'a6199027fe5b4239c84171d2bca4c0ff44ec86a515494d5a39b237b212d429bd', join(speech, 'whisper'), 'whisper-bin-ubuntu-x64'],
  win
    ? [piper + 'piper_windows_amd64.zip', 'f3c58906402b24f3a96d92145f58acba6d86c9b5db896d207f78dc80811efcea', join(speech, 'piper'), 'piper']
    : [piper + 'piper_linux_x86_64.tar.gz', 'a50cb45f355b7af1f6d758c1b360717877ba0a398cc8cbe6d2a7a3a26e225992', join(speech, 'piper'), 'piper'],
  ['https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base-q5_1.bin', '422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898', join(speech, 'models/ggml-base-q5_1.bin')],
  [voices + 'es_ES/davefx/medium/es_ES-davefx-medium.onnx', '6658b03b1a6c316ee4c265a9896abc1393353c2d9e1bca7d66c2c442e222a917', join(speech, 'voices/es_ES-davefx-medium.onnx')],
  [voices + 'es_ES/davefx/medium/es_ES-davefx-medium.onnx.json', '0e0dda87c732f6f38771ff274a6380d9252f327dca77aa2963d5fbdf9ec54842', join(speech, 'voices/es_ES-davefx-medium.onnx.json')],
  [voices + 'es_MX/ald/medium/es_MX-ald-medium.onnx', '019b3803293c93e34a206dd2e53a3889209a514e786fd7144f7b70196c579b63', join(speech, 'voices/es_MX-ald-medium.onnx')],
  [voices + 'es_MX/ald/medium/es_MX-ald-medium.onnx.json', 'efab736e62e5321dd5d063d1b46e63c59ce655419816355b81d025c1a8d6b03c', join(speech, 'voices/es_MX-ald-medium.onnx.json')],
  ['https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task', 'fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1', join(pub, 'hand_landmarker.task')],
]

const sha = (data) => createHash('sha256').update(data).digest('hex')

async function get([url, hash, dest, inner]) {
  if (inner ? existsSync(dest) : existsSync(dest) && sha(readFileSync(dest)) === hash) return console.log('ya está  ', dest)
  const res = await fetch(url)
  if (!res.ok) throw new Error(`${res.status} al descargar ${url}`)
  const data = Buffer.from(await res.arrayBuffer())
  if (sha(data) !== hash) throw new Error(`La suma SHA-256 no coincide: ${url}`)
  mkdirSync(join(dest, '..'), { recursive: true })
  if (!inner) return writeFileSync(dest, data), console.log('listo    ', dest)

  const tmp = dest + '.tmp'
  rmSync(tmp, { recursive: true, force: true })
  mkdirSync(tmp)
  const archive = join(tmp, 'pkg')
  writeFileSync(archive, data)
  // Windows' own bsdtar reads zip files; a GNU tar earlier in PATH does not.
  execFileSync(win ? join(process.env.SystemRoot, 'System32/tar.exe') : 'tar', ['-xf', 'pkg'], { cwd: tmp })
  renameSync(join(tmp, inner), dest)
  rmSync(tmp, { recursive: true, force: true })
  if (!win) for (const bin of ['whisper-server', 'piper']) if (existsSync(join(dest, bin))) chmodSync(join(dest, bin), 0o755)
  console.log('listo    ', dest)
}

mkdirSync(join(pub, 'wasm'), { recursive: true })
const wasm = join(root, 'node_modules/@mediapipe/tasks-vision/wasm')
for (const f of ['vision_wasm_module_internal.js', 'vision_wasm_module_internal.wasm']) cpSync(join(wasm, f), join(pub, 'wasm', f))
await Promise.all(files.map(get))
