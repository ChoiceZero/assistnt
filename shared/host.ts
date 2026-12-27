/** Names the model may use. What each one runs is decided by the desktop application (src-tauri), never here. */
export const APPS = ['calculadora', 'explorador', 'ajustes', 'navegador', 'bloc de notas', 'paint', 'administrador de tareas', 'recortes']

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
}

/** Read-only questions each one answers. */
export const INFO: Record<string, string[]> = {
  hermes: ['estado', 'habilidades', 'programadas', 'destinos'],
  openclaw: ['estado', 'habilidades', 'programadas'],
}
