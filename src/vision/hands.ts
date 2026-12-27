import { t } from '../../shared/i18n'
import type { FromWorker, ToWorker } from './hand.worker'
import HandWorker from './hand.worker?worker'
import type { RawHand } from './landmarks'

export interface HandStats { fps: number; ms: number; dropped: number; delegate: string }

/** Feeds camera frames to MediaPipe in a worker. One frame in flight at most; the rest are dropped, never queued. */
export class HandTrackingService {
  stats: HandStats = { fps: 0, ms: 0, dropped: 0, delegate: '' }
  private worker?: Worker
  private busy = false
  private frame = 0
  private last = 0
  private settle = () => {}

  /** False when it was stopped before it was ready. */
  async start(video: HTMLVideoElement, options: { confidence: number; fps: number }, onHands: (h: RawHand[], now: number) => void, onError: (m: string) => void): Promise<boolean> {
    this.stop()
    const worker = (this.worker = new HandWorker())
    const send = (m: ToWorker, transfer: Transferable[] = []) => worker.postMessage(m, transfer)
    this.stats = { fps: 0, ms: 0, dropped: 0, delegate: '' }
    await new Promise<void>((resolve, reject) => {
      this.settle = resolve
      worker.onerror = (e) => reject(new Error(e.message || t`No se ha podido cargar MediaPipe.`))
      worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
        if (data.type === 'error') return reject(new Error(data.message))
        if (data.type === 'ready') {
          this.stats.delegate = data.delegate
          resolve()
        }
      }
      send({ type: 'init', confidence: options.confidence })
    }).catch((e) => {
      if (this.worker === worker) this.stop()
      throw e
    })
    if (this.worker !== worker) return false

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
      if (now - sent < 1000 / options.fps - 4) return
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
