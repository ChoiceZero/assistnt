import { Channel, invoke as invokeNative } from '@tauri-apps/api/core'
import { t } from '../shared/i18n'
import type { AgentInfo, CoreApi, CoreChannel, HostConfig, HostFunction, MainEvent, OpenWindow } from '../shared/types'
import { adopt } from './docking'
import { counting } from './power'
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
  act: (fn: HostFunction, args: Record<string, string> = {}) => invoke<string>('act', { function: fn, args }).then((said) => {
    if (fn === 'open_app' || fn === 'open_folder' || fn === 'open_file') void adopt()
    if (fn === 'power') counting(args.action, fromNative(said))
    return fromNative(said)
  }),
  /** Also what is about to turn the computer off. */
  cancelAgents: () => invoke<void>('cancel_agents').then(() => counting('cancelar')),
  /** Only the agent that answers as the brain. */
  cancelChat: () => invoke<void>('cancel_chat'),
  /** Why the last order to turn the computer off was not obeyed, once. */
  /** Answers when the action that is waiting has finished, or will not happen. */
  powerFailure: () => invoke<string | null>('power_failure').then((e) => e && fromNative(e)),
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
  openLink: (url: string) => invoke<void>('open_link', { url }).then(() => void adopt()),
  /** The window of the last thing opened, once it appears. */
  openedWindow: () => invoke<OpenWindow | null>('opened_window'),
  /** Puts a window of another program over these pixels of ours, or behind everything. */
  dockWindow: (id: string, place: [number, number, number, number] | null) => invoke<void>('dock_window', { id, place }),
  token: () => invoke<string>('core_token'),
  sync: () => invoke<void>('sync_core'),
  /** Tells the core which programs there are. */
  findPrograms: () => invoke<void>('find_programs'),
  /** Builds and starts the containers. With `again`, it answers false and does nothing if they were stopped on purpose. */
  startInfra: (again: boolean, onLine: (line: string) => void) => {
    const lines = new Channel<string>()
    lines.onmessage = (line) => onLine(fromNative(line))
    return invoke<boolean>('start_infra', { again, lines })
  },
  /** The containers and the agents. What they keep stays. */
  stopInfra: () => invoke<void>('stop_infra'),
  /** Closes this window and the agents, not the containers. */
  quit: () => invoke<void>('quit'),
}

let socket: WebSocket | undefined
let next = 0
const waiting = new Map<number, { resolve: (v: never) => void; reject: (e: Error) => void }>()

function release(): void {
  socket = undefined
  waiting.forEach((w) => w.reject(new Error(t`Se ha perdido la conexión con la infraestructura.`)))
  waiting.clear()
}

/** One attempt. Resolves when the core has accepted us and knows about this computer. `wanted` turns false when somebody has started again meanwhile: the connection is theirs. */
export async function connect(onEvent: (e: MainEvent) => void, onClose: () => void, wanted: () => boolean): Promise<void> {
  // Starting again over a live connection: its end must not start another one.
  if (socket) {
    socket.onclose = null
    socket.close()
    release()
  }
  const token = await host.token()
  const ws = new WebSocket(URL)
  await new Promise<void>((resolve, reject) => {
    ws.onopen = () => (wanted() ? ws.send(token) : ws.close()) // the core serves only the last one to arrive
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
  // Until it is ready, losing it only fails this attempt: whoever called decides whether to try again.
  const lost = new Promise<never>((_, reject) => {
    ws.onclose = () => {
      if (socket !== ws) return reject(new Error(t`Se ha perdido la conexión con la infraestructura.`))
      release()
      onClose()
    }
  })
  try {
    await Promise.race([host.sync(), lost])
    if (!wanted()) throw new Error(t`Se ha perdido la conexión con la infraestructura.`)
  } catch (e) {
    ws.onclose = ws.onmessage = null
    ws.close()
    throw e
  }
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
