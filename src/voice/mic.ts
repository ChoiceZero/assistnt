import { RATE } from './vad'

/** Owns the microphone. Stopping releases the device, so the system indicator goes off too. */
export class Mic {
  private stream?: MediaStream
  private ctx?: AudioContext
  private run = 0

  /** Resolves to false when `stop` or another `start` arrived in the meantime. */
  async start(deviceId: string, onFrame: (f: Float32Array) => void, onLost: () => void): Promise<boolean> {
    this.stop()
    const run = ++this.run
    try {
      await this.open(run, deviceId, onFrame, onLost)
    } catch (e) {
      if (run === this.run) throw e
    }
    return run === this.run
  }

  private async open(run: number, deviceId: string, onFrame: (f: Float32Array) => void, onLost: () => void): Promise<void> {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { ...(deviceId ? { deviceId: { ideal: deviceId } } : {}), echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    })
    if (run !== this.run) return stream.getTracks().forEach((t) => t.stop())
    this.stream = stream
    this.ctx = new AudioContext({ sampleRate: RATE })
    await this.ctx.audioWorklet.addModule('/mic-worklet.js')
    if (run !== this.run) return
    const node = new AudioWorkletNode(this.ctx, 'mic', { numberOfOutputs: 0, channelCount: 1, channelCountMode: 'explicit' })
    node.port.onmessage = (e) => run === this.run && onFrame(e.data)
    this.ctx.createMediaStreamSource(stream).connect(node)
    stream.getAudioTracks()[0].onended = () => run === this.run && onLost()
  }

  stop(): void {
    this.run++
    this.stream?.getTracks().forEach((t) => t.stop())
    void this.ctx?.close()
    this.stream = this.ctx = undefined
  }
}
