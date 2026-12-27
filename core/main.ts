import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { serve } from './server'

const { JARVIS_TOKEN: token, DATA_DIR = 'out/data', SPEECH_DIR = 'resources/speech', PORT = '48765', LISTEN = '127.0.0.1', SEARCH_URL, RELEASES_URL } = process.env
if (!token || token.length < 16) {
  console.error('Falta JARVIS_TOKEN (16 caracteres o más).')
  process.exit(1)
}
mkdirSync(DATA_DIR, { recursive: true })
const log = (message: string) => console.log(`${new Date().toISOString()} ${message}`)
process.on('uncaughtException', (e) => log(`Excepción: ${e.stack}`))
process.on('unhandledRejection', (e) => log(`Promesa rechazada: ${(e as Error)?.stack ?? e}`))

const core = await serve({ token, db: join(DATA_DIR, 'jarvis.db'), speechDir: resolve(SPEECH_DIR), modelsDir: resolve(DATA_DIR, 'speech'), search: SEARCH_URL, releases: RELEASES_URL, port: Number(PORT), listen: LISTEN, log })
log(`Núcleo listo en ${LISTEN}:${core.port}`)
for (const signal of ['SIGTERM', 'SIGINT'] as const) process.on(signal, () => void core.close().finally(() => process.exit(0)))
