import { t } from '../../shared/i18n'
import type { FromWorker, ToWorker } from './detect'
import HandWorker from './hand.worker?worker'
import type { RawHand } from './landmarks'

export interface HandStats { fps: number; ms: number; dropped: number; delegate: string }

/** What this file uses of a worker. */
interface Analyst {
  onmessage: ((e: MessageEvent<FromWorker>) => void) | null
  onerror: ((e: ErrorEvent) => void) | null
  postMessage: (m: ToWorker, transfer: Transferable[]) => void
  terminate: () => void
  inPage?: boolean
}
async function inPage(): Promise<Analyst> {
  const { detector } = await import('./detect')
  const it = detector((data) => analyst.onmessage?.({ data } as MessageEvent<FromWorker>))
  const analyst: Analyst = { onmessage: null, onerror: null, inPage: true, postMessage: (m) => void it.handle(m), terminate: it.close }
  return analyst
}

/** Feeds camera frames to MediaPipe in a worker. One frame in flight at most; the rest are dropped, never queued. */
export class HandTrackingService {
  stats: HandStats = { fps: 0, ms: 0, dropped: 0, delegate: '' }
  private worker?: Analyst
  private busy = false
  private frame = 0
  private last = 0
  private settle = () => {}

  /** False when it was stopped before it was ready. */
  async start(video: HTMLVideoElement, options: { confidence: number; fps: number }, onHands: (h: RawHand[], now: number) => void, onError: (m: string) => void): Promise<boolean> {
    this.stop()
    return this.run(new HandWorker(), video, options, onHands, onError)
  }
  private async run(worker: Analyst, video: HTMLVideoElement, options: { confidence: number; fps: number }, onHands: (h: RawHand[], now: number) => void, onError: (m: string) => void): Promise<boolean> {
    this.worker = worker
    let able = true
    const send = (m: ToWorker, transfer: Transferable[] = []) => worker.postMessage(m, transfer)
    this.stats = { fps: 0, ms: 0, dropped: 0, delegate: '' }
    await new Promise<void>((resolve, reject) => {
      this.settle = resolve
      worker.onerror = (e) => reject(new Error(e.message || t`No se ha podido cargar MediaPipe.`))
      worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
        if (data.type === 'error') return reject(new Error(data.message))
        if (data.type === 'ready') this.stats.delegate = data.delegate
        else able = false
        resolve()
      }
      send({ type: 'init', confidence: options.confidence })
    }).catch((e) => {
      if (this.worker === worker) this.stop()
      throw e
    })
    if (this.worker !== worker) return false
    if (!able) {
      worker.terminate()
      const other = await (worker.inPage ? Promise.reject(new Error(t`No se ha podido cargar MediaPipe.`)) : inPage()).catch((e) => {
        if (this.worker === worker) this.stop()
        throw e
      })
      return this.worker === worker && this.run(other, video, options, onHands, onError)
    }

    worker.onerror = (e) => this.worker === worker && onError(e.message || t`No se ha podido cargar MediaPipe.`)
    worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
      if (this.worker !== worker) return
      this.busy = false
      if (data.type === 'error') return onError(data.message)
      if (data.type !== 'result') return
      const now = performance.now()
      if (this.last) this.stats.fps += (1000 / Math.max(1, now - this.last) - this.stats.fps) * 0.1
      this.last = now
      this.stats.ms += (data.ms - this.stats.ms) * 0.1
      onHands(data.hands, data.at)
    }
    let sent = 0
    const tick = async (now: number) => {
      if (this.worker !== worker) return
      this.frame = video.requestVideoFrameCallback(tick)
      // In the page nothing else moves meanwhile, so it takes half of the time at most.
      if (now - sent < Math.max(1000 / options.fps - 4, worker.inPage ? 2 * this.stats.ms : 0)) return
      if (this.busy) return void this.stats.dropped++
      this.busy = true
      sent = now
      try {
        const bitmap = await createImageBitmap(video)
        if (this.worker === worker) send({ type: 'frame', bitmap, at: now }, [bitmap])
        else bitmap.close()
      } catch {
        if (this.worker === worker) this.busy = false // the video is stopping
      }
    }
    this.frame = video.requestVideoFrameCallback(tick)
    this.video = video
    return true
  }
  private video?: HTMLVideoElement

  /** Terminating the worker frees the model, its wasm memory and its GPU context at once. */
  stop(): void {
    this.video?.cancelVideoFrameCallback(this.frame)
    this.worker?.terminate()
    this.worker = this.video = undefined
    this.busy = false
    this.last = 0
    this.settle() // a terminated worker never answers
  }

  get running(): boolean {
    return !!this.worker
  }
}
