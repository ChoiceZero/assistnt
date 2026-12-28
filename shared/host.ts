import { t } from './i18n'
import type { T3Thread } from './types'

/** Names the model may use. What each one runs is decided by the desktop application (src-tauri), never here. */
export const APPS = ['calculadora', 'explorador', 'ajustes', 'navegador', 'correo', 'gmail', 'outlook', 'bloc de notas', 'paint', 'administrador de tareas', 'recortes']

/** The package managers it can use, in the order of src-tauri/src/apps.rs. */
export const SOURCES = ['winget', 'flatpak', 'snap']

export const AGENTS: Record<string, { label: string }> = {
  claude: { label: 'Claude Code' },
  codex: { label: 'Codex' },
  opencode: { label: 'OpenCode' },
  gemini: { label: 'Gemini CLI' },
  copilot: { label: 'GitHub Copilot CLI' },
  aider: { label: 'Aider' },
  grok: { label: 'Grok CLI' },
  hermes: { label: 'Hermes Agent' },
  openclaw: { label: 'OpenClaw (Moltbot)' },
  t3: { label: 'T3 Code' },
}

/** Read-only questions each one answers. */
export const INFO: Record<string, string[]> = {
  hermes: ['estado', 'habilidades', 'programadas', 'destinos'],
  openclaw: ['estado', 'habilidades', 'programadas'],
}

/** Those that can install plugins or skills from a command. Which ones exactly, and how, is in src-tauri/src/agents.rs. */
export const EXTENDS = ['claude', 'codex', 'opencode', 'gemini', 'copilot', 'hermes', 'openclaw']

/** T3 Code's own states, in words. */
export const t3Status = ({ waiting, status }: T3Thread): string =>
  waiting ? t`Espera tu respuesta`
  : ['queued', 'starting', 'running', 'waiting'].includes(status) ? t`Trabajando`
  : status === 'failed' ? t`Ha fallado`
  : ['interrupted', 'cancelled'].includes(status) ? t`Detenido` : t`Terminado`
