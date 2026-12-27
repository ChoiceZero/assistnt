import type { CameraState } from '../../shared/types'

/** Owns the webcam. It is off until `start` and nothing else in the app opens it. */
export class CameraManager {
  state: CameraState = 'DISABLED'
  error = ''
  readonly video = Object.assign(document.createElement('video'), { muted: true, playsInline: true })
  private stream?: MediaStream

  constructor(private onChange: (s: CameraState, error: string) => void) {
    // Browsers pause a video that leaves the page. Hand tracking needs it running with its panel closed too.
    this.video.onpause = () => {
      if (this.stream) this.video.play().catch(() => {})
    }
  }

  private set(state: CameraState, error = ''): void {
    this.state = state
    this.error = error
    this.onChange(state, error)
  }

  async start(o: { deviceId: string; width: number; fps: number }): Promise<void> {
    if (this.state === 'ACTIVE') return
    if (this.state !== 'DISABLED' && this.state !== 'ERROR') throw new Error('La cámara está ocupada. Prueba en un momento.')
    try {
      this.set('REQUESTING_PERMISSION')
      const devices = await navigator.mediaDevices.enumerateDevices()
      if (!devices.some((d) => d.kind === 'videoinput')) throw new Error('No hay ninguna cámara conectada.')
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: { ...(o.deviceId ? { deviceId: { ideal: o.deviceId } } : {}), width: { ideal: o.width }, frameRate: { ideal: o.fps } },
      })
      this.set('INITIALIZING')
      this.stream.getVideoTracks()[0].onended = () => {
        this.release()
        this.set('ERROR', 'La cámara se ha desconectado.')
      }
      this.video.srcObject = this.stream
      await this.video.play()
      this.set('ACTIVE')
    } catch (e) {
      this.release()
      const { name, message } = e as Error
      const text = name === 'NotAllowedError' ? 'Windows no permite usar la cámara. Revisa Configuración > Privacidad > Cámara.'
        : name === 'NotReadableError' ? 'Otra aplicación está usando la cámara.'
        : name === 'NotFoundError' ? 'No hay ninguna cámara conectada.' : message
      this.set('ERROR', text)
      throw new Error(text)
    }
  }

  stop(): void {
    if (this.state === 'DISABLED') return
    this.set('STOPPING')
    this.release()
    this.set('DISABLED')
  }

  private release(): void {
    this.stream?.getTracks().forEach((t) => {
      t.onended = null
      t.stop()
    })
    this.stream = undefined
    this.video.srcObject = null
  }
}
