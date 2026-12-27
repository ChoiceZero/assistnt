import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron } from 'playwright-core'

export const root = join(import.meta.dirname, '../..')
export const shots = join(root, 'out/e2e')
mkdirSync(shots, { recursive: true })
const profiles = []
export const profile = () => (profiles.push(mkdtempSync(join(tmpdir(), 'jarvis-e2e-'))), profiles.at(-1))
process.on('exit', () => {
  for (const p of profiles) try { rmSync(p, { recursive: true, force: true, maxRetries: 3 }) } catch { /* Windows may still hold a file */ }
})

export async function launch(data, flags = []) {
  const exe = process.env.JARVIS_EXE
  const app = await _electron.launch({
    executablePath: exe ?? createRequire(import.meta.url)('electron'),
    args: [...(exe ? [] : [root]), '--mute-audio', ...(process.platform === 'linux' ? ['--ozone-platform=headless'] : []), ...flags],
    env: { ...process.env, JARVIS_DATA: data },
  })
  const page = await app.firstWindow()
  page.setDefaultTimeout(5000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  await page.setViewportSize({ width: 1440, height: 900 }).catch(() => {})
  await page.waitForSelector('.command input')
  return { app, page, errors }
}

let failed = 0
setTimeout(() => (console.log('FALLO tiempo máximo'), process.exit(1)), 120_000).unref()
export async function step(name, work) {
  const start = Date.now()
  try {
    await work()
    console.log(`ok    ${name} (${Date.now() - start} ms)`)
  } catch (e) {
    failed++
    console.log(`FALLO ${name}: ${e.message.split('\n').slice(0, 6).join('\n')}`)
    if (/Timeout|closed/.test(e.message)) finish() // the interface is gone: the rest would only wait
  }
}
export const finish = () => process.exit(failed ? 1 : 0)
export function check(ok, message) {
  if (!ok) throw new Error(message)
}
/** Waits until `read` returns something truthy, for up to `ms`. */
export async function until(read, message, ms = 15_000) {
  const end = Date.now() + ms
  for (;;) {
    const v = await read()
    if (v) return v
    if (Date.now() > end) throw new Error(typeof message === 'function' ? await message() : message)
    await new Promise((r) => setTimeout(r, 100))
  }
}
