import { detector, type ToWorker } from './detect'

const { handle } = detector((m) => self.postMessage(m))
self.onmessage = ({ data }: MessageEvent<ToWorker>) => handle(data)
