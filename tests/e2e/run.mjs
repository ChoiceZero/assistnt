// Runs the end-to-end parts, each with its own profile. See app.mjs for the two ways of opening JARVIS.
//   node tests/e2e/run.mjs [part...]
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const parts = process.argv.slice(2).length ? process.argv.slice(2) : ['desk', 'panels', 'pages', 'voice', 'hands', 'brain']
const run = (part) => new Promise((resolve) => {
  const child = spawn(process.execPath, [fileURLToPath(new URL(`./${part}.mjs`, import.meta.url))], { stdio: ['ignore', 'pipe', 'pipe'] })
  for (const s of [child.stdout, child.stderr]) s.setEncoding('utf8').on('data', (d) => process.stdout.write(d.replace(/^(?=.)/gm, `[${part}] `)))
  child.on('close', resolve)
})
const codes = []
// The real application is single instance and has one fixed port.
if (process.env.JARVIS_EXE) for (const part of parts) codes.push(await run(part))
else codes.push(...(await Promise.all(parts.map(run))))
process.exit(codes.some((code) => code !== 0) ? 1 : 0)
