import { spawn } from 'node:child_process'
import { accessSync, constants, mkdirSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, join } from 'node:path'
import type { AgentInfo } from '../../shared/types'

interface Agent {
  label: string
  bin: string
  /** Arguments for one unattended run. `edit` is the user's "may modify files" switch. */
  args: (edit: boolean) => string[]
  /** How the task travels: standard input, or as the value of the last argument. */
  input: 'stdin' | 'arg'
  /** The agent applies its own permission settings and ignores the switch. */
  ownPermissions?: boolean
  url: string
}

export const AGENTS: Record<string, Agent> = {
  claude: { label: 'Claude Code', bin: 'claude', input: 'stdin', args: (e) => ['-p', '--permission-mode', e ? 'acceptEdits' : 'plan'], url: 'https://code.claude.com' },
  codex: { label: 'Codex', bin: 'codex', input: 'stdin', args: (e) => ['exec', '--skip-git-repo-check', '--color', 'never', '--sandbox', e ? 'workspace-write' : 'read-only', '-'], url: 'https://github.com/openai/codex' },
  opencode: { label: 'OpenCode', bin: 'opencode', input: 'stdin', args: (e) => (e ? ['run'] : ['run', '--agent', 'plan']), url: 'https://opencode.ai' },
  gemini: { label: 'Gemini CLI', bin: 'gemini', input: 'stdin', args: (e) => ['--skip-trust', '--approval-mode', e ? 'auto_edit' : 'plan'], url: 'https://github.com/google-gemini/gemini-cli' },
  copilot: { label: 'GitHub Copilot CLI', bin: 'copilot', input: 'stdin', args: (e) => ['-s', '--no-ask-user', ...(e ? ['--allow-tool=write'] : [])], url: 'https://github.com/github/copilot-cli' },
  aider: { label: 'Aider', bin: 'aider', input: 'arg', args: (e) => ['--yes', '--no-git', '--no-pretty', ...(e ? [] : ['--dry-run']), '--message'], url: 'https://aider.chat' },
  grok: { label: 'Grok CLI', bin: 'grok', input: 'arg', args: (e) => [...(e ? ['--always-approve'] : []), '-p'], url: 'https://docs.grok.com/build' },
  hermes: { label: 'Hermes Agent', bin: 'hermes', input: 'arg', args: () => ['-z'], ownPermissions: true, url: 'https://github.com/NousResearch/hermes-agent' },
  openclaw: { label: 'OpenClaw (Moltbot)', bin: 'openclaw', input: 'stdin', args: () => ['agent', '--session-key', 'jarvis', '--message-file', '-'], ownPermissions: true, url: 'https://openclaw.ai' },
}

/** Read-only queries, as fixed argument lists. */
export const INFO: Record<string, Record<string, string[]>> = {
  hermes: { estado: ['status'], habilidades: ['skills', 'list'], programadas: ['cron', 'list'], destinos: ['send', '--list'] },
  openclaw: { estado: ['health'], habilidades: ['skills', 'list', '--eligible'], programadas: ['cron', 'list'] },
}

const win = process.platform === 'win32'
/** Installers often use folders a desktop app does not inherit in PATH. */
const EXTRA = win
  ? [join(process.env.APPDATA ?? '', 'npm'), join(homedir(), '.local', 'bin')]
  : [join(homedir(), '.local/bin'), join(homedir(), '.opencode/bin'), '/usr/local/bin', '/opt/homebrew/bin']

export function which(bin: string): string | undefined {
  for (const dir of [...(process.env.PATH ?? '').split(delimiter), ...EXTRA]) {
    if (!dir) continue
    for (const ext of win ? ['.exe', '.cmd', '.bat'] : ['']) {
      const file = join(dir, bin + ext)
      try {
        accessSync(file, constants.X_OK)
        if (statSync(file).isFile()) return file
      } catch { /* not here */ }
    }
  }
}

/**
 * Text that goes on a command line. A leading space stops it being read as an option, and for .cmd launchers
 * (npm on Windows) cmd.exe would interpret quotes, percent signs and line breaks, so they are replaced.
 */
export function safeArg(text: string, batch: boolean): string {
  const t = text.startsWith('-') ? ` ${text}` : text
  return batch ? t.replace(/"/g, "'").replace(/[%^!&|<>\r\n]+/g, ' ') : t
}

const ANSI = /\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07]*(?:\x07|\x1b\\))/g

export class Agents {
  private children = new Set<() => void>()

  constructor(private config: () => { workspace: string; allowEdits: boolean }, private timeoutMs = 15 * 60_000) {}

  installed = (id: string) => Object.hasOwn(AGENTS, id) && !!which(AGENTS[id].bin)
  any = () => Object.keys(AGENTS).some(this.installed)

  list(): AgentInfo[] {
    return Object.entries(AGENTS).map(([id, a]) => ({ id, label: a.label, installed: this.installed(id), ownPermissions: !!a.ownPermissions, info: Object.keys(INFO[id] ?? {}), url: a.url }))
  }

  cancel(): void {
    this.children.forEach((kill) => kill())
  }

  async run(id: string, task: string, signal?: AbortSignal): Promise<string> {
    const a = AGENTS[id]
    const args = a.args(this.config().allowEdits)
    return this.exec(id, a.input === 'arg' ? [...args, { text: task }] : args, a.input === 'stdin' ? task : '', signal)
  }

  async info(id: string, what: string, signal?: AbortSignal): Promise<string> {
    const args = INFO[id]?.[what]
    if (!args) throw new Error(`${AGENTS[id]?.label ?? id} no ofrece «${what}».`)
    return this.exec(id, args, '', signal)
  }

  async send(id: string, channel: string, target: string | undefined, message: string, signal?: AbortSignal): Promise<string> {
    if (!/^[a-z0-9_-]+$/i.test(channel)) throw new Error('El canal no es válido.')
    if (id === 'hermes') await this.exec(id, ['send', '--to', { text: target ? `${channel}:${target}` : channel }], message, signal)
    else {
      if (!target) throw new Error('OpenClaw necesita un destinatario.')
      await this.exec(id, ['message', 'send', '--channel', channel, '--target', { text: target }, '--message', { text: message }], '', signal)
    }
    return `Mensaje enviado por ${channel}.`
  }

  /** `{ text }` marks arguments that come from the user or a model. No shell ever sees them unescaped. */
  private exec(id: string, args: (string | { text: string })[], stdin: string, signal?: AbortSignal): Promise<string> {
    const { label, bin, url } = AGENTS[id]
    const file = which(bin)
    if (!file) return Promise.reject(new Error(`${label} no está instalado. Más información en ${url}`))
    const cwd = this.config().workspace || join(homedir(), 'JARVIS')
    mkdirSync(cwd, { recursive: true })
    const batch = /\.(cmd|bat)$/i.test(file)
    const argv = args.map((a) => (typeof a === 'string' ? a : safeArg(a.text, batch)))
    const child = batch
      ? spawn(process.env.ComSpec ?? 'cmd.exe', ['/d', '/s', '/c', `"${[file, ...argv].map((a) => `"${a}"`).join(' ')}"`], { cwd, windowsHide: true, windowsVerbatimArguments: true })
      : spawn(file, argv, { cwd, windowsHide: true, detached: !win })

    return new Promise((resolve, reject) => {
      let out = ''
      let err = ''
      let reason = ''
      const kill = (why = 'Tarea cancelada.') => {
        reason ||= why
        if (!child.pid) return
        // The launcher starts other processes: stop the whole tree.
        if (win) spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true })
        else try { process.kill(-child.pid, 'SIGTERM') } catch { /* already gone */ }
      }
      const stop = () => kill()
      const timer = setTimeout(() => kill(`${label} ha superado el tiempo máximo.`), this.timeoutMs)
      this.children.add(stop)
      signal?.addEventListener('abort', stop)
      const done = () => {
        clearTimeout(timer)
        this.children.delete(stop)
        signal?.removeEventListener('abort', stop)
      }
      child.stdout.setEncoding('utf8').on('data', (d) => (out = (out + d).slice(-200_000)))
      child.stderr.setEncoding('utf8').on('data', (d) => (err = (err + d).slice(-20_000)))
      child.stdin.on('error', () => {}) // the agent may exit without reading
      child.stdin.end(stdin)
      child.on('error', (e) => {
        done()
        reject(new Error(`No he podido iniciar ${label}: ${e.message}`))
      })
      child.on('close', (code) => {
        done()
        const text = out.replace(ANSI, '').trim()
        if (reason) reject(new Error(reason))
        else if (code !== 0) reject(new Error(`${label} ha terminado con error ${code}.\n${(err.replace(ANSI, '').trim() || text).slice(-1500)}`))
        else resolve(text || `${label} ha terminado sin devolver texto.`)
      })
    })
  }
}
