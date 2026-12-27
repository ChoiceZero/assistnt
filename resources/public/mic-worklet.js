registerProcessor('mic', class extends AudioWorkletProcessor {
  buffer = new Float32Array(512)
  at = 0
  process([input]) {
    for (const v of input[0] ?? []) {
      this.buffer[this.at++] = v
      if (this.at === 512) {
        this.port.postMessage(this.buffer, [this.buffer.buffer])
        this.buffer = new Float32Array(512)
        this.at = 0
      }
    }
    return true
  }
})
