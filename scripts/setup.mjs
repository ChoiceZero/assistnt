// Puts MediaPipe and its hand model where the interface serves them, so the installed app never downloads them.
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dirname, '..')
const pub = join(root, 'resources/public')
mkdirSync(join(pub, 'wasm'), { recursive: true })
for (const f of ['vision_wasm_module_internal.js', 'vision_wasm_module_internal.wasm']) cpSync(join(root, 'node_modules/@mediapipe/tasks-vision/wasm', f), join(pub, 'wasm', f))

const url = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task'
const hash = 'fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1'
const file = join(pub, 'hand_landmarker.task')
const sha = (data) => createHash('sha256').update(data).digest('hex')
if (!existsSync(file) || sha(readFileSync(file)) !== hash) {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`${res.status} al descargar ${url}`)
  const data = Buffer.from(await res.arrayBuffer())
  if (sha(data) !== hash) throw new Error(`La suma SHA-256 no coincide: ${url}`)
  writeFileSync(file, data)
}
