import { sentences } from '../../shared/text'

/** Speaks a queue of replies sentence by sentence, preparing the next while one plays. */
export class Player {
  onChange: (speaking: boolean) => void = () => {}
  onError: (e: Error) => void = () => {}
  /** What is being said, to tell our own echo from the user. */
  spoken = ''
  readonly bins = new Uint8Array(64)
  private ctx = new AudioContext()
  private gain = this.ctx.createGain()
  private analyser = this.ctx.createAnalyser()
  private source?: AudioBufferSourceNode
  private run = 0
  private tail: Promise<void> = Promise.resolve()

  constructor(private synthesize: (text: string) => Promise<ArrayBuffer>) {
    this.analyser.fftSize = 128
    this.gain.connect(this.analyser).connect(this.ctx.destination)
  }

  set volume(v: number) {
    this.gain.gain.value = v
  }

  sample(): Uint8Array {
    this.analyser.getByteFrequencyData(this.bins)
    return this.bins
  }

  speak(text: string): Promise<void> {
    const run = this.run
    return (this.tail = this.tail.then(() => this.play(text, run)).catch((e: Error) => {
      if (run !== this.run) return // nobody is waiting for it any more
      this.onChange(false)
      this.onError(e)
    }))
  }

  private async play(text: string, run: number): Promise<void> {
    const parts = sentences(text)
    if (!parts.length || run !== this.run) return
    const load = async (part: string) => this.ctx.decodeAudioData(await this.synthesize(part))
    this.spoken = text
    this.onChange(true)
    let next = load(parts[0])
    for (let i = 0; i < parts.length; i++) {
      const buffer = await next
      if (run !== this.run) return
      if (i + 1 < parts.length) {
        next = load(parts[i + 1])
        next.catch(() => {}) // reported when awaited
      }
      await new Promise<void>((resolve) => {
        const source = (this.source = this.ctx.createBufferSource())
        source.buffer = buffer
        source.connect(this.gain)
        source.onended = () => resolve()
        source.start()
      })
      if (run !== this.run) return
    }
    this.onChange(false)
  }

  /** A short tone: "I heard my name, go on". */
  chime(): void {
    const osc = this.ctx.createOscillator()
    const env = this.ctx.createGain()
    const t = this.ctx.currentTime
    osc.frequency.setValueAtTime(660, t)
    osc.frequency.setValueAtTime(990, t + 0.09)
    env.gain.setValueAtTime(0.15, t)
    env.gain.exponentialRampToValueAtTime(0.001, t + 0.25)
    osc.connect(env).connect(this.gain)
    osc.start(t)
    osc.stop(t + 0.25)
  }

  pause = () => this.ctx.suspend()
  resume = () => this.ctx.resume()

  /** Stops at once and drops everything queued. */
  stop(): void {
    this.run++
    this.tail = Promise.resolve() // what comes next does not wait for a voice still being prepared
    void this.ctx.resume()
    this.source?.stop()
    this.source = undefined
    this.spoken = ''
    this.onChange(false)
  }
}
