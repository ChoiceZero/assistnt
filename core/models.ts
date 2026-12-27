import { createHash } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { mkdir, rename, rm } from 'node:fs/promises'
import { dirname } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { t } from '../shared/i18n'

/** Saves a file only if it is the expected one. Until it is complete it has another name, so nobody uses half of it. */
export async function download(url: string, to: string, sha256: string, progress: (bytes: number) => void = () => {}): Promise<void> {
  const part = `${to}.part`
  const hash = createHash('sha256')
  let bytes = 0
  await mkdir(dirname(to), { recursive: true })
  try {
    const res = await fetch(url).catch(() => { throw new Error(t`No hay conexión con ${new URL(url).host}.`) })
    if (!res.ok || !res.body) throw new Error(t`ha respondido ${res.status}`)
    await pipeline(res.body, async function* (chunks: AsyncIterable<Uint8Array>) {
      for await (const chunk of chunks) {
        hash.update(chunk)
        progress((bytes += chunk.length))
        yield chunk
      }
    }, createWriteStream(part))
    if (hash.digest('hex') !== sha256) throw new Error(t`El archivo descargado no es el esperado.`)
    await rename(part, to)
  } finally {
    await rm(part, { force: true })
  }
}
