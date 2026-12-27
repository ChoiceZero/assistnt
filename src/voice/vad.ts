export const RATE = 16000
const PAD = RATE * 0.4

export type VadEvent = { type: 'start' } | { type: 'end'; audio: Float32Array } | null

/**
 * Voice activity by energy above an adaptive noise floor, with hysteresis.
 * shortcut: any loud steady sound counts as speech; switch to Silero VAD if noisy rooms cause useless transcriptions.
 */
export class Vad {
  level = -90
  private floor = -60
  private loud = 0
  private quiet = 0
  private speaking = false
  private chunks: Float32Array[] = []
  private samples = 0

  constructor(public options: { sensitivity: number; silenceMs: number }) {}

  /** `strict` raises the bar while JARVIS itself is talking. */
  push(frame: Float32Array, strict = false): VadEvent {
    let sum = 0
    for (const v of frame) sum += v * v
    this.level = Math.max(-90, 10 * Math.log10(sum / frame.length + 1e-9))
    const ms = (frame.length / RATE) * 1000
    // Falls quickly to a quieter room, creeps up slowly so speech does not become the floor.
    this.floor = this.level < this.floor ? this.floor * 0.9 + this.level * 0.1 : this.floor + (this.speaking ? 0.5 : 3) * (ms / 1000)
    this.floor = Math.min(-25, Math.max(-75, this.floor))
    const on = Math.max(-58, this.floor + 18 - 12 * this.options.sensitivity) + (strict ? 8 : 0)

    this.chunks.push(frame)
    this.samples += frame.length
    if (!this.speaking) {
      this.loud = this.level > on ? this.loud + ms : 0
      // Keep the start of the word that triggers detection.
      while (this.samples - this.chunks[0].length > PAD) this.samples -= this.chunks.shift()!.length
      if (this.loud < (strict ? 200 : 90)) return null
      this.speaking = true
      this.quiet = 0
      return { type: 'start' }
    }
    this.quiet = this.level < on - 4 ? this.quiet + ms : 0
    if (this.quiet < this.options.silenceMs && this.samples < RATE * 20) return null
    const audio = new Float32Array(this.samples)
    let at = 0
    for (const c of this.chunks) {
      audio.set(c, at)
      at += c.length
    }
    this.reset()
    return { type: 'end', audio }
  }

  reset(): void {
    this.speaking = false
    this.loud = this.quiet = this.samples = 0
    this.chunks = []
  }
}

/** 16-bit mono WAV with silence at both ends: Whisper drops words that touch the edge of a clip. */
export function toWav(audio: Float32Array): ArrayBuffer {
  const count = audio.length + PAD * 2
  const view = new DataView(new ArrayBuffer(44 + count * 2))
  const ascii = (at: number, s: string) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)))
  ascii(0, 'RIFF'); view.setUint32(4, 36 + count * 2, true); ascii(8, 'WAVEfmt ')
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true)
  view.setUint32(24, RATE, true); view.setUint32(28, RATE * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true)
  ascii(36, 'data'); view.setUint32(40, count * 2, true)
  audio.forEach((v, i) => view.setInt16(44 + (PAD + i) * 2, Math.max(-1, Math.min(1, v)) * 32767, true))
  return view.buffer
}
