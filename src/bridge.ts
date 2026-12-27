import { Channel, invoke as invokeNative } from '@tauri-apps/api/core'
import { t } from '../shared/i18n'
import type { AgentInfo, CoreApi, CoreChannel, HostConfig, HostFunction, MainEvent } from '../shared/types'
import { fromNative } from './native'

const URL = 'ws://127.0.0.1:48765'

const invoke = <T>(command: string, args?: Record<string, unknown>): Promise<T> =>
  invokeNative<T>(command, args).catch((e) => { throw new Error(fromNative(String((e as Error)?.message ?? e))) })

/** Requests to the desktop application's native side (src-tauri). */
export interface Host {
  config: HostConfig
  agents: AgentInfo[]
  /** adb is installed. */
  phone: boolean
  /** Which keys are stored; never the keys. */
  secrets: string[]
}
export const host = {
  state: () => invoke<Host>('host_state'),
  /** Runs one of the listed functions. `args` is checked again on the other side. */
  act: (fn: HostFunction, args: Record<string, string> = {}) => invoke<string>('act', { function: fn, args }).then(fromNative),
  cancelAgents: () => invoke<void>('cancel_agents'),
  allowEdits: (on: boolean) => invoke<void>('allow_edits', { on }),
  /** Open with the user's session. */
  autostart: (on: boolean) => invoke<void>('autostart', { on }),
  pickWorkspace: () => invoke<void>('pick_workspace'),
  addApp: (name: string) => invoke<void>('add_app', { name }),
  removeApp: (name: string) => invoke<void>('remove_app', { name }),
  /** Write only: a stored key never comes back to the interface. */
  setSecret: (provider: string, server: string, value: string) => invoke<void>('set_secret', { provider, host: server, value }),
  /** The user chooses where. False if they change their mind. */
  saveExport: (name: string, text: string) => invoke<boolean>('save_export', { name, text }),
  /** Forgets the keys, the programs, the folder and what the window itself keeps. */
  clear: () => invoke<void>('clear_computer'),
  /** Forgets whether the microphone and the camera were allowed in this window. */
  askAgain: () => invoke<void>('ask_again'),
  /** A web page of the project, in the system's browser. The other side has the list of the allowed ones. */
  openLink: (url: string) => invoke<void>('open_link', { url }),
  token: () => invoke<string>('core_token'),
  sync: () => invoke<void>('sync_core'),
  /** Builds and starts the containers. False when someone else runs the core (development). */
  startInfra: (onLine: (line: string) => void) => {
    const lines = new Channel<string>()
    lines.onmessage = (line) => onLine(fromNative(line))
    return invoke<boolean>('start_infra', { lines })
  },
}

let socket: WebSocket | undefined
let next = 0
const waiting = new Map<number, { resolve: (v: never) => void; reject: (e: Error) => void }>()

/** One attempt. Resolves when the core has accepted us and knows about this computer. */
export async function connect(onEvent: (e: MainEvent) => void, onClose: () => void): Promise<void> {
  const token = await host.token()
  const ws = new WebSocket(URL)
  await new Promise<void>((resolve, reject) => {
    ws.onopen = () => ws.send(token)
    ws.onclose = (e) => reject(new Error(e.code === 4001 ? t`El contenedor tiene otra clave de acceso. Pulsa «Reintentar» para recrearlo.` : t`Sin conexión con la infraestructura.`))
    ws.onmessage = () => resolve()
  })
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data) as { event: MainEvent } | { id: number; ok: boolean; value: never; error: string }
    if ('event' in m) return onEvent(m.event)
    const w = waiting.get(m.id)
    waiting.delete(m.id)
    if (m.ok) w?.resolve(m.value)
    else w?.reject(new Error(m.error))
  }
  ws.onclose = () => {
    if (socket === ws) socket = undefined
    waiting.forEach((w) => w.reject(new Error(t`Se ha perdido la conexión con la infraestructura.`)))
    waiting.clear()
    onClose()
  }
  await host.sync()
  socket = ws
}

export function call<C extends CoreChannel>(channel: C, ...args: Parameters<CoreApi[C]>): Promise<ReturnType<CoreApi[C]>> {
  return new Promise((resolve, reject) => {
    if (!socket) return reject(new Error(t`La infraestructura todavía no está lista.`))
    const id = ++next
    waiting.set(id, { resolve, reject })
    socket.send(JSON.stringify({ id, channel, args }))
  })
}
