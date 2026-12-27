import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, opendir, realpath, stat, statfs } from 'node:fs/promises'
import { cpus, freemem, homedir, hostname, totalmem, uptime, version } from 'node:os'
import { basename, extname, isAbsolute, join, relative, sep } from 'node:path'
import { promisify } from 'node:util'
import { FOLDER_ALIASES } from '../../shared/commands'
import { fold } from '../../shared/text'
import type { CustomApp, SystemInfo } from '../../shared/types'

const system32 = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32')

/** Authorised applications. A target is a program path or a Windows URI, never text from the model. */
export const APPS: Record<string, string> = {
  calculadora: join(system32, 'calc.exe'),
  explorador: homedir(),
  ajustes: 'ms-settings:',
  navegador: 'https://duckduckgo.com',
  'bloc de notas': join(system32, 'notepad.exe'),
  paint: existsSync(join(system32, 'mspaint.exe')) ? join(system32, 'mspaint.exe') : 'ms-paint:',
  'administrador de tareas': join(system32, 'taskmgr.exe'),
  recortes: 'ms-screenclip:',
}

/** Files that run code when opened. */
const RUNNABLE = new Set('.exe .msi .msix .appx .appxbundle .bat .cmd .com .ps1 .psm1 .vbs .vbe .js .jse .wsf .wsh .hta .scr .pif .cpl .msc .reg .lnk .url .jar .py .pyw .inf .scf .chm .application .gadget .settingcontent-ms .library-ms .iso .img .vhd .vhdx .sh .desktop .appimage'.split(' '))
const HIDDEN = /^(\.|\$|~\$)|^(AppData|node_modules|Application Data|Local Settings)$/i
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i

/** The few Electron calls needed, passed in so the rest can be tested without Electron. */
export interface Shell {
  openPath: (path: string) => Promise<string>
  openExternal: (url: string) => Promise<void>
  trashItem: (path: string) => Promise<void>
  folder: (name: 'home' | 'desktop' | 'documents' | 'downloads' | 'pictures' | 'music' | 'videos') => string
  gpu: () => Promise<string>
  scripts: string
}

export class WindowsController {
  constructor(private shell: Shell, private customApps: () => CustomApp[], private windows = process.platform === 'win32') {}

  private folders(): Record<string, string> {
    const f = this.shell.folder
    return {
      inicio: f('home'), escritorio: f('desktop'), documentos: f('documents'), descargas: f('downloads'),
      imagenes: f('pictures'), musica: f('music'), videos: f('videos'),
    }
  }

  /** Resolves links and rejects anything outside the user's own folders, hidden folders included. */
  private async inside(path: string): Promise<string> {
    let real: string
    try {
      real = await realpath(path)
    } catch {
      throw new Error(`No existe «${path}».`)
    }
    for (const root of Object.values(this.folders())) {
      const rel = relative(await realpath(root).catch(() => root), real)
      if (rel === '') return real
      if (!isAbsolute(rel) && rel.split(sep)[0] !== '..' && !rel.split(sep).some((part) => HIDDEN.test(part))) return real
    }
    throw new Error('Esa ruta está fuera de tus carpetas personales.')
  }

  /** Accepts a full path or a name; a name must lead to a single result. */
  async locate(name: string, folder = false): Promise<string> {
    if (isAbsolute(name)) return this.inside(name)
    const { found } = await this.search(name)
    const kinds = await Promise.all(found.map(async (p) => ((await stat(p)).isDirectory() === folder ? p : '')))
    const all = kinds.filter(Boolean)
    const exact = all.filter((p) => fold(basename(p)) === fold(name) || fold(basename(p, extname(p))) === fold(name))
    const hits = exact.length ? exact : all
    if (!hits.length) throw new Error(`No encuentro ${folder ? 'ninguna carpeta' : 'ningún archivo'} con el nombre «${name}».`)
    if (hits.length > 1) throw new Error(`Hay ${hits.length} coincidencias con «${name}». Dime cuál.\n${hits.slice(0, 10).join('\n')}`)
    return this.inside(hits[0])
  }

  private async open(path: string): Promise<void> {
    const error = await this.shell.openPath(path)
    if (error) throw new Error(`Windows no ha podido abrirlo: ${error}`)
  }

  async openApp(name: string): Promise<string> {
    const key = fold(name)
    const custom = this.customApps().find((a) => fold(a.name) === key)
    const target = custom?.path ?? (Object.hasOwn(APPS, key) ? APPS[key] : undefined)
    if (!target) throw new Error(`«${name}» no está en la lista de aplicaciones autorizadas. Puedes añadirla en Configuración.`)
    if (/^(https|ms-[a-z]+):/.test(target)) {
      if (!this.windows && target.startsWith('ms-')) throw new Error('Esa aplicación solo existe en Windows.')
      await this.shell.openExternal(target)
    } else {
      if (!existsSync(target)) throw new Error(`No encuentro el programa de «${name}» en este ordenador.`)
      await this.open(target)
    }
    return `He abierto ${custom?.name ?? key}.`
  }

  async openFolder(name: string): Promise<string> {
    const key = FOLDER_ALIASES[fold(name)]
    const path = key ? this.folders()[key] : await this.locate(name, true)
    if (!(await stat(path)).isDirectory()) throw new Error('Eso no es una carpeta.')
    await this.open(path)
    return `He abierto la carpeta ${basename(path)}.`
  }

  async openFile(name: string): Promise<string> {
    const path = await this.locate(name)
    if ((await stat(path)).isDirectory()) throw new Error('Eso es una carpeta, no un archivo.')
    if (RUNNABLE.has(extname(path).toLowerCase())) throw new Error('Por seguridad no abro programas ni scripts como si fueran archivos.')
    await this.open(path)
    return `He abierto ${basename(path)}.`
  }

  async search(query: string, budgetMs = 5000, max = 50): Promise<{ found: string[]; partial: boolean }> {
    const words = fold(query).split(/\s+/).filter(Boolean)
    if (!words.length) throw new Error('Dime qué nombre buscar.')
    const { inicio, ...known } = this.folders()
    const queue = [...new Set([...Object.values(known), inicio])].map((dir) => ({ dir, depth: 0 }))
    const seen = new Set<string>()
    const found: string[] = []
    const deadline = Date.now() + budgetMs
    for (let next = queue.shift(); next; next = queue.shift()) {
      if (seen.has(next.dir)) continue
      seen.add(next.dir)
      try {
        for await (const entry of await opendir(next.dir)) {
          if (Date.now() > deadline || found.length >= max) return { found, partial: true }
          if (HIDDEN.test(entry.name) || entry.isSymbolicLink()) continue
          const path = join(next.dir, entry.name)
          const name = fold(entry.name)
          if (words.every((w) => name.includes(w)) && !found.includes(path)) found.push(path)
          if (entry.isDirectory() && next.depth < 8) queue.push({ dir: path, depth: next.depth + 1 })
        }
      } catch { /* folder without permission */ }
    }
    return { found, partial: false }
  }

  async createFolder(name: string, parent?: string): Promise<string> {
    if (/[<>:"/\\|?*]/.test(name) || /[. ]$/.test(name) || RESERVED.test(name) || HIDDEN.test(name)) throw new Error(`«${name}» no es un nombre de carpeta válido.`)
    const key = FOLDER_ALIASES[fold(parent ?? 'escritorio')]
    const base = key ? this.folders()[key] : await this.locate(parent!, true)
    const path = join(await this.inside(base), name)
    try {
      await mkdir(path)
    } catch (e) {
      throw new Error((e as NodeJS.ErrnoException).code === 'EEXIST' ? `Ya existe «${name}» en ${basename(base)}.` : `No he podido crear la carpeta: ${(e as Error).message}`)
    }
    return `He creado la carpeta ${name} en ${basename(base)}.\n${path}`
  }

  async trash(name: string): Promise<string> {
    const path = await this.locate(name)
    const roots = await Promise.all(Object.values(this.folders()).map((f) => realpath(f).catch(() => f)))
    if (roots.includes(path)) throw new Error('No borro carpetas principales del usuario.')
    await this.shell.trashItem(path)
    if (existsSync(path)) throw new Error('El archivo sigue en su sitio: Windows no lo ha movido.')
    return `He enviado ${basename(path)} a la papelera.`
  }

  private async script(action: string, title = ''): Promise<{ ok: boolean; title: string; id?: string; windows?: string[] }> {
    if (!this.windows) throw new Error('La gestión de ventanas solo funciona en Windows.')
    const { stdout } = await promisify(execFile)(
      join(system32, 'WindowsPowerShell\\v1.0\\powershell.exe'),
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', join(this.shell.scripts, 'windows.ps1')],
      { windowsHide: true, timeout: 20000, env: { ...process.env, JARVIS_ACTION: action, JARVIS_TITLE: title, JARVIS_PID: String(process.pid) } },
    )
    return JSON.parse(stdout.trim())
  }

  /** Pins the window a question refers to, so focus changes while answering cannot redirect the action. */
  async pin(title?: string): Promise<{ id: string; title: string }> {
    const r = await this.script('find', title)
    if (!r.ok) throw new Error(title ? `No encuentro ninguna ventana «${title}».` : 'No hay ninguna ventana abierta.')
    return { id: r.id!, title: r.title }
  }

  async window(action: string, title?: string): Promise<string> {
    const r = await this.script(action, title)
    if (action === 'list') return r.windows!.length ? `Hay ${r.windows!.length} ventanas abiertas.\n${r.windows!.join('\n')}` : 'No hay ventanas abiertas.'
    if (!r.title) throw new Error(title ? `No encuentro ninguna ventana «${title}».` : 'No hay ninguna ventana abierta.')
    if (!r.ok) throw new Error(action === 'close' ? `«${r.title}» no se ha cerrado. Puede que esté preguntando si quieres guardar.` : `Windows no ha aplicado el cambio a «${r.title}».`)
    const done: Record<string, string> = { minimize: 'He minimizado', maximize: 'He maximizado', switch: 'He cambiado a', close: 'He cerrado' }
    return `${done[action]} «${r.title}».`
  }

  async info(): Promise<SystemInfo> {
    const sample = () => cpus().reduce((t, c) => {
      const total = Object.values(c.times).reduce((a, b) => a + b, 0)
      return { idle: t.idle + c.times.idle, total: t.total + total }
    }, { idle: 0, total: 0 })
    const a = sample()
    await new Promise((r) => setTimeout(r, 250))
    const b = sample()
    const disk = await statfs(this.shell.folder('home'))
    return {
      os: version(), host: hostname(), cpu: cpus()[0]?.model.trim() ?? 'desconocido', cores: cpus().length,
      cpuLoad: Math.round(100 * (1 - (b.idle - a.idle) / Math.max(1, b.total - a.total))),
      memTotal: totalmem(), memFree: freemem(), diskTotal: disk.blocks * disk.bsize, diskFree: disk.bavail * disk.bsize,
      gpu: await this.shell.gpu(), uptime: uptime(),
    }
  }
}
