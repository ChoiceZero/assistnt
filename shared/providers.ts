import { tr } from './i18n'

/** Everything that can act as the brain. `kind` picks the wire protocol; there are only four. */
interface Provider {
  label: string
  kind: 'ollama' | 'openai' | 'anthropic' | 'cli'
  /** For `cli`, the agent the desktop application runs. */
  baseUrl: string
  /** Used until the user picks one from the live list. */
  model?: string
  needsKey?: boolean
  /** A full agent with its own tools and permissions: JARVIS tools are not offered to it. */
  agent?: boolean
  help: string
}

const define = <T extends Record<string, Provider>>(p: T): Record<keyof T, Provider> => p

export const PROVIDERS = define({
  ollama: { label: 'Ollama', kind: 'ollama', baseUrl: 'http://ollama:11434', model: 'qwen2.5:3b', help: 'Motor principal. Viene en la infraestructura de Docker. Si ya tienes Ollama instalado en Windows, escribe http://localhost:11434 y usará tu tarjeta gráfica.' },
  lmstudio: { label: 'LM Studio', kind: 'openai', baseUrl: 'http://localhost:1234/v1', help: 'Activa el servidor local en la pestaña Developer.' },
  llamacpp: { label: 'llama.cpp', kind: 'openai', baseUrl: 'http://localhost:8080/v1', help: 'Arranca llama-server con --jinja para que funcionen las herramientas.' },
  vllm: { label: 'vLLM', kind: 'openai', baseUrl: 'http://localhost:8000/v1', help: 'Arranca vllm serve con --enable-auto-tool-choice.' },
  hermes: { label: 'Hermes Agent', kind: 'openai', baseUrl: 'http://localhost:8642/v1', model: 'hermes-agent', needsKey: true, agent: true, help: 'Pon API_SERVER_ENABLED=true y API_SERVER_KEY en ~/.hermes/.env y ejecuta hermes gateway.' },
  openclaw: { label: 'OpenClaw (Moltbot)', kind: 'openai', baseUrl: 'http://localhost:18789/v1', model: 'openclaw', needsKey: true, agent: true, help: 'Activa gateway.http.endpoints.chatCompletions.enabled y usa el token del gateway.' },
  claudecode: { get label() { return tr('Claude Code (tu sesión)') }, kind: 'cli', baseUrl: 'cli:claude', agent: true, help: 'Usa el programa claude instalado en tu ordenador, con tu sesión y sin clave. Tarda más que los otros motores.' },
  codex: { get label() { return tr('Codex (tu sesión)') }, kind: 'cli', baseUrl: 'cli:codex', agent: true, help: 'Usa el programa codex instalado en tu ordenador, con tu sesión y sin clave. Tarda más que los otros motores.' },
  anthropic: { label: 'Claude (Anthropic)', kind: 'anthropic', baseUrl: 'https://api.anthropic.com', model: 'claude-opus-5-6', needsKey: true, help: 'De pago. Clave en platform.claude.com.' },
  openai: { label: 'OpenAI', kind: 'openai', baseUrl: 'https://api.openai.com/v1', needsKey: true, help: 'De pago.' },
  gemini: { label: 'Google Gemini', kind: 'openai', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', needsKey: true, help: 'Clave en Google AI Studio.' },
  openrouter: { label: 'OpenRouter', kind: 'openai', baseUrl: 'https://openrouter.ai/api/v1', needsKey: true, help: 'Una clave para muchos modelos.' },
  groq: { label: 'Groq', kind: 'openai', baseUrl: 'https://api.groq.com/openai/v1', needsKey: true, help: 'Servicio externo.' },
  mistral: { label: 'Mistral', kind: 'openai', baseUrl: 'https://api.mistral.ai/v1', needsKey: true, help: 'Servicio externo.' },
  deepseek: { label: 'DeepSeek', kind: 'openai', baseUrl: 'https://api.deepseek.com/v1', needsKey: true, help: 'Servicio externo.' },
  xai: { label: 'xAI Grok', kind: 'openai', baseUrl: 'https://api.x.ai/v1', needsKey: true, help: 'Servicio externo.' },
  custom: { get label() { return tr('Otro compatible con OpenAI') }, kind: 'openai', baseUrl: 'http://localhost:8000/v1', help: 'Cualquier servidor con /v1/chat/completions.' },
})
export type ProviderId = keyof typeof PROVIDERS

export function isLocal(url: string): boolean {
  try {
    // "ollama" is the container next to ours.
    return /^(localhost|ollama|127(\.\d+){3}|\[::1\])$/.test(new URL(url).hostname)
  } catch {
    return false
  }
}
