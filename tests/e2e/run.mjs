// Drives the real application. Each part has its own profile, so they run at the same time.
//   node tests/e2e/run.mjs            every part
//   JARVIS_EXE=path node tests/e2e/run.mjs   an installed copy instead of the build in out/
import { spawn } from 'node:child_process'

const parts = process.argv.slice(2).length ? process.argv.slice(2) : ['desk', 'voice', 'hands', 'brain']
const codes = await Promise.all(parts.map((part) => new Promise((resolve) => {
  const child = spawn(process.execPath, [new URL(`./${part}.mjs`, import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1')], { stdio: ['ignore', 'pipe', 'pipe'] })
  for (const s of [child.stdout, child.stderr]) s.setEncoding('utf8').on('data', (d) => process.stdout.write(d.replace(/^(?=.)/gm, `[${part}] `)))
  child.on('close', resolve)
})))
process.exit(codes.some(Boolean) ? 1 : 0)
