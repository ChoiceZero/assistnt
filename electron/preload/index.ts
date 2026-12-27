import { contextBridge, ipcRenderer } from 'electron'
import type { Channel, MainEvent } from '../../shared/types'

// Written out so the interface can reach these channels and nothing else. `satisfies` keeps it in step with Api.
const channels = {
  'settings:get': 1, 'settings:patch': 1, 'settings:reset': 1,
  'assistant:send': 1, 'assistant:cancel': 1, 'assistant:clear': 1,
  'ai:status': 1, 'ai:pull': 1, 'ai:start': 1, 'ai:secret': 1,
  'speech:status': 1, 'speech:transcribe': 1, 'speech:synthesize': 1,
  'memory:list': 1, 'memory:save': 1, 'memory:update': 1, 'memory:remove': 1, 'memory:clear': 1,
  'actions:list': 1, 'actions:clear': 1, 'system:info': 1, 'tools:list': 1,
  'agents:list': 1, 'agents:run': 1, 'agents:info': 1, 'agents:cancel': 1, 'agents:workspace': 1,
  'apps:add': 1, 'ui:result': 1, 'log:error': 1,
} satisfies Record<Channel, 1>

contextBridge.exposeInMainWorld('jarvis', {
  call: (channel: string, ...args: unknown[]) =>
    Object.hasOwn(channels, channel) ? ipcRenderer.invoke(channel, ...args) : Promise.reject(new Error('Canal no permitido')),
  onEvent: (listener: (e: MainEvent) => void) => {
    const handler = (_: unknown, e: MainEvent) => listener(e)
    ipcRenderer.on('event', handler)
    return () => void ipcRenderer.off('event', handler)
  },
})
