import { spawn } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs'
import { rename } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { Agents, safeArg } from '../electron/agents/agents'
import { WindowsController, type Shell } from '../electron/windows/controller'

const win = process.platform === 'win32'
const temp = () => realpathSync.native(mkdtempSync(join(tmpdir(), 'jarvis-')))

describe('archivos y aplicaciones', () => {
  let home: string
  let opened: string[]
  let c: WindowsController
  const put = (path: string) => (mkdirSync(join(home, path, '..'), { recursive: true }), writeFileSync(join(home, path), 'x'))
  beforeEach(() => {
    home = temp()
    opened = []
    for (const d of ['Desktop', 'Documents', 'Downloads', 'Pictures', 'Music', 'Videos']) mkdirSync(join(home, d))
    const names: Record<string, string> = { home: '', desktop: 'Desktop', documents: 'Documents', downloads: 'Downloads', pictures: 'Pictures', music: 'Music', videos: 'Videos' }
    mkdirSync(join(home, '.papelera'))
    c = new WindowsController({
      openPath: async (p) => (opened.push(p), ''), openExternal: async (u) => void opened.push(u),
      trashItem: (p) => rename(p, join(home, '.papelera', 'x')), folder: (n) => join(home, names[n]), gpu: async () => 'GPU', scripts: 'resources',
    }, () => [{ name: 'Mi App', path: process.execPath }])
  })

  it('busca sin acentos y no entra en carpetas ocultas', async () => {
    put('Documents/Trabajo Año 2026.docx')
    put('Documents/a/b/trabajo.txt')
    put('AppData/trabajo.log')
    put('.ssh/trabajo')
    expect((await c.search('trabajo')).found).toHaveLength(2)
    expect((await c.search('ano trabajo')).found).toHaveLength(1)
  })
  it('abre un archivo único y pregunta si hay varios', async () => {
    put('Documents/informe.pdf')
    await c.openFile('informe')
    expect(opened).toEqual([join(home, 'Documents/informe.pdf')])
    put('Downloads/informe.txt')
    await expect(c.openFile('informe')).rejects.toThrow('Dime cuál')
  })
  it.each(['juego.exe', 'virus.PS1', 'a.lnk', 'b.bat', 'c.js'])('no abre %s', async (f) => {
    put(`Downloads/${f}`)
    await expect(c.openFile(join(home, 'Downloads', f))).rejects.toThrow('seguridad')
    expect(opened).toEqual([])
  })
  it('no sale de las carpetas del usuario', async () => {
    const outside = temp()
    writeFileSync(join(outside, 'secreto.txt'), 'x')
    put('.ssh/id_rsa')
    await expect(c.openFile(join(outside, 'secreto.txt'))).rejects.toThrow('fuera')
    await expect(c.openFile(join(home, 'Documents', '..', '..', '..'))).rejects.toThrow()
    await expect(c.openFile(join(home, '.ssh/id_rsa'))).rejects.toThrow('fuera')
    symlinkSync(outside, join(home, 'Documents/enlace'), 'junction')
    await expect(c.openFile(join(home, 'Documents/enlace/secreto.txt'))).rejects.toThrow('fuera')
    await expect(c.trash(join(outside, 'secreto.txt'))).rejects.toThrow('fuera')
  })
  it('crea carpetas y rechaza nombres peligrosos', async () => {
    expect(await c.createFolder('Proyectos')).toContain('Proyectos')
    expect(existsSync(join(home, 'Desktop/Proyectos'))).toBe(true)
    await expect(c.createFolder('Proyectos')).rejects.toThrow('Ya existe')
    await c.createFolder('Diseño', 'documentos')
    expect(existsSync(join(home, 'Documents/Diseño'))).toBe(true)
    for (const bad of ['../fuera', 'a/b', 'CON', 'nul.txt', 'x:', 'fin.', '.oculta']) await expect(c.createFolder(bad), bad).rejects.toThrow('válido')
  })
  it('envía a la papelera, pero nunca las carpetas principales', async () => {
    put('Documents/viejo.txt')
    await c.trash(join(home, 'Documents/viejo.txt'))
    expect(existsSync(join(home, 'Documents/viejo.txt'))).toBe(false)
    await expect(c.trash(join(home, 'Documents'))).rejects.toThrow('principales')
  })
  it('solo abre aplicaciones autorizadas', async () => {
    await expect(c.openApp('cmd.exe')).rejects.toThrow('autorizadas')
    await expect(c.openApp('constructor')).rejects.toThrow('autorizadas')
    await c.openApp('mi app')
    expect(opened).toEqual([process.execPath])
  })
  it('da datos reales del sistema', async () => {
    const i = await c.info()
    expect(i.cpuLoad).toBeGreaterThanOrEqual(0)
    expect(i.cpuLoad).toBeLessThanOrEqual(100)
    expect(i.diskTotal).toBeGreaterThan(i.diskFree)
    expect(i.memTotal).toBeGreaterThan(1e9)
  })
  it.skipIf(win)('dice que las ventanas solo se controlan en Windows', async () => expect(c.window('list')).rejects.toThrow('Windows'))
})

describe.runIf(win)('ventanas de Windows reales', () => {
  it('encuentra, minimiza, maximiza, cambia y cierra', { timeout: 120_000 }, async () => {
    const c = new WindowsController({ scripts: 'resources' } as Shell, () => [])
    const form = spawn('powershell', ['-NoProfile', '-Command', 'Add-Type -AssemblyName System.Windows.Forms; $f = New-Object Windows.Forms.Form; $f.Text = $env:TITULO; [void]$f.ShowDialog()'], { env: { ...process.env, TITULO: 'Prueba Ñandú' } })
    try {
      await expect.poll(() => c.window('list'), { timeout: 40_000, interval: 500 }).toContain('Prueba Ñandú')
      expect(await c.window('minimize', 'prueba nandu')).toBe('He minimizado «Prueba Ñandú».')
      expect(await c.window('maximize', 'prueba nandu')).toBe('He maximizado «Prueba Ñandú».')
      expect(await c.window('switch', 'prueba nandu')).toBe('He cambiado a «Prueba Ñandú».')
      const { id } = await c.pin('prueba nandu')
      expect(await c.window('close', id)).toBe('He cerrado «Prueba Ñandú».')
      await expect(c.window('minimize', 'prueba nandu')).rejects.toThrow('No encuentro')
    } finally {
      form.kill()
    }
  })
})

describe('agentes', () => {
  const work = temp()
  /** Installs a fake CLI, through a .cmd launcher on Windows as npm does, that reports what it received. */
  function fake(name: string, body: string): void {
    const js = join(work, `${name}.cjs`)
    writeFileSync(js, body)
    if (win) writeFileSync(join(work, `${name}.cmd`), `@ECHO off\r\n"${process.execPath}" "%~dp0\\${name}.cjs" %*\r\n`)
    else {
      writeFileSync(join(work, name), `#!/bin/sh\nexec "${process.execPath}" "${js}" "$@"\n`)
      chmodSync(join(work, name), 0o755)
    }
  }
  const echo = `let i='';process.stdin.on('data',d=>i+=d).on('end',()=>console.log(JSON.stringify({args:process.argv.slice(2),stdin:i,cwd:process.cwd()})))`
  process.env.PATH = work + delimiter + process.env.PATH
  const config = { workspace: work, allowEdits: false }
  const agents = new Agents(() => config, 4000)
  const evil = `hola "&echo HACKED>${join(work, 'hacked.txt')}&" %PATH% $(touch x) \`id\`\nsegunda línea ñ`

  it('manda la tarea por la entrada estándar, intacta', async () => {
    fake('codex', echo)
    const r = JSON.parse(await agents.run('codex', evil))
    expect(r).toMatchObject({ stdin: evil, cwd: work })
    expect(r.args).toContain('read-only')
    config.allowEdits = true
    expect(JSON.parse(await agents.run('codex', 'x')).args).toContain('workspace-write')
    config.allowEdits = false
  })
  it('una tarea en la línea de órdenes no puede inyectar nada', async () => {
    fake('hermes', echo)
    const { args } = JSON.parse(await agents.run('hermes', evil))
    expect(args).toHaveLength(2)
    expect(args[1]).toContain('segunda línea ñ')
    expect(existsSync(join(work, 'hacked.txt'))).toBe(false)
    expect(JSON.parse(await agents.run('hermes', '--yolo')).args[1]).toBe(' --yolo')
    expect(safeArg('50% "x" & y\n', true)).toBe("50  'x'   y ")
  })
  it('Hermes y Moltbot: consultas y mensajes', async () => {
    fake('openclaw', echo)
    expect(JSON.parse(await agents.info('openclaw', 'estado')).args).toEqual(['health'])
    await expect(agents.info('openclaw', 'destinos')).rejects.toThrow('no ofrece')
    expect(await agents.send('openclaw', 'telegram', '@ana', 'hola')).toBe('Mensaje enviado por telegram.')
    expect(await agents.send('hermes', 'telegram', undefined, 'hola')).toContain('enviado')
    await expect(agents.send('hermes', 'a b;', undefined, 'x')).rejects.toThrow('canal')
  })
  it('cuenta los fallos, no los oculta', async () => {
    fake('codex', `console.error('sin sesión');process.exit(3)`)
    await expect(agents.run('codex', 'x')).rejects.toThrow(/error 3[\s\S]*sin sesión/)
    await expect(agents.run('aider', 'x')).rejects.toThrow('no está instalado')
  })
  it('cancela y respeta el tiempo máximo', async () => {
    fake('codex', 'setInterval(()=>{},1000)')
    const job = agents.run('codex', 'x')
    setTimeout(() => agents.cancel(), 400)
    await expect(job).rejects.toThrow('cancelada')
    await expect(agents.run('codex', 'x')).rejects.toThrow('tiempo máximo')
  })
})
