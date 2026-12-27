import { createHash } from 'node:crypto'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { download } from '../core/models'
import { serve } from '../core/server'
import type { LocalModel } from '../shared/models'

const dir = mkdtempSync(join(tmpdir(), 'modelos-'))
let server: Server
let url: string
const seen: string[] = []
let hold: (() => void) | undefined
beforeAll(async () => {
  server = createServer(async (req, res) => {
    let body = ''
    for await (const c of req) body += c
    seen.push(`${req.method} ${req.url} ${body}`)
    if (req.url === '/api/pull') return void (hold = () => res.end('{"status":"success"}'))
    if (req.url === '/archivo') return res.end('contenido')
    res.end(JSON.stringify(req.url === '/v1/models' ? { data: [{ id: 'mio' }] } : { models: [{ name: 'uno:latest', size: 7 }, { name: 'dos:1b', size: 9 }] }))
  })
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
afterAll(() => (server.closeAllConnections(), server.close(), rmSync(dir, { recursive: true })))

it('solo guarda un archivo si es el que esperaba', async () => {
  const good = createHash('sha256').update('contenido').digest('hex')
  const steps: number[] = []
  await download(`${url}/archivo`, join(dir, 'voices/a'), good, (n) => steps.push(n))
  expect([readFileSync(join(dir, 'voices/a'), 'utf8'), steps.at(-1)]).toEqual(['contenido', 9])
  await expect(download(`${url}/archivo`, join(dir, 'voices/b'), 'otra')).rejects.toThrow('no es el esperado')
  await expect(download('http://127.0.0.1:9/x', join(dir, 'voices/c'), good)).rejects.toThrow('No hay conexión')
  expect(readdirSync(join(dir, 'voices'))).toEqual(['a'])
})

it('reúne los modelos de los motores que responden, cambia de uno a otro y no borra el que está en uso', async () => {
  const token = 'x'.repeat(32)
  const core = await serve({ token, db: ':memory:', speechDir: 'no-existe', port: 0, listen: '127.0.0.1', log: () => {} })
  const call = async (channel: string, ...args: unknown[]) => {
    const r = await fetch(`http://127.0.0.1:${core.port}/call`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ id: 1, channel, args }) }).then((r) => r.json())
    if (!r.ok) throw new Error(r.error)
    return r.value
  }
  const list = async () => ((await call('models:list')) as LocalModel[]).filter((m) => m.kind === 'ia' && m.ready).map((m) => `${m.provider} ${m.id}${m.active ? ' *' : ''}${m.removable ? '' : ' fijo'}`)
  const closed = 'http://127.0.0.1:9/v1'
  await call('settings:patch', { ai: { baseUrl: { ollama: url, lmstudio: `${url}/v1`, llamacpp: closed, vllm: closed }, model: { ollama: 'uno' } } })
  expect(await list()).toEqual(['ollama dos:1b', 'ollama uno:latest *', 'lmstudio mio fijo'])
  await expect(call('models:remove', 'ia', 'uno:latest')).rejects.toThrow('en uso')
  await expect(call('models:remove', 'ia', 'mio')).rejects.toThrow('no válido')
  await call('settings:patch', { ai: { provider: 'lmstudio', model: { lmstudio: 'mio' } } })
  expect(await list()).toEqual(['ollama dos:1b', 'ollama uno:latest', 'lmstudio mio * fijo'])
  await call('models:remove', 'ia', 'uno:latest')
  expect(seen.at(-1)).toBe('DELETE /api/delete {"model":"uno:latest"}')

  await call('ai:pull', 'tres')
  await expect(call('ai:pull', 'cuatro')).rejects.toThrow('Espera a que termine la descarga de tres')
  await expect.poll(() => !!hold).toBe(true)
  hold!()
  await expect.poll(() => call('ai:pull', 'cuatro').then(() => 'libre', () => 'ocupado')).toBe('libre')
  await expect(call('speech:pull', '../x')).rejects.toThrow('no válido')
  await core.close()
})
