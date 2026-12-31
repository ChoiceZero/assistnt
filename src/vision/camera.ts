import { t } from '../../shared/i18n'
import type { CameraState } from '../../shared/types'

/** Owns the webcam. It is off until `start` and nothing else in the app opens it. */
export class CameraManager {
  state: CameraState = 'DISABLED'
  error = ''
  readonly video = Object.assign(document.createElement('video'), { muted: true, playsInline: true })
  private stream?: MediaStream
  /** Changes when the camera is stopped, so a start still waiting for permission knows it is no longer wanted. */
  private turn = 0

  constructor(private onChange: (s: CameraState, error: string) => void) {
    // Browsers pause a video that leaves the page. Hand tracking needs it running with its panel closed too.
    this.video.onpause = () => {
      if (this.stream) this.video.play().catch(() => {})
    }
    this.park()
  }

  /** Back out of sight, when no panel shows it. The one of Linux only plays a video that is in the page. */
  park(): void {
    document.body.append(this.video)
  }

  private set(state: CameraState, error = ''): void {
    this.state = state
    this.error = error
    this.onChange(state, error)
  }

  async start(o: { deviceId: string; width: number; fps: number }): Promise<void> {
    if (this.state === 'ACTIVE') return
    if (this.state !== 'DISABLED' && this.state !== 'ERROR') throw new Error(t`La cámara está ocupada. Prueba en un momento.`)
    const turn = ++this.turn
    const wanted = () => {
      if (turn !== this.turn) throw new Error(t`La cámara se ha apagado antes de arrancar.`)
    }
    try {
      this.set('REQUESTING_PERMISSION')
      const devices = await navigator.mediaDevices.enumerateDevices()
      if (!devices.some((d) => d.kind === 'videoinput')) throw new Error(t`No hay ninguna cámara conectada.`)
      wanted()
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { ...(o.deviceId ? { deviceId: { ideal: o.deviceId } } : {}), width: { ideal: o.width }, frameRate: { ideal: o.fps } },
      })
      if (turn !== this.turn) stream.getTracks().forEach((track) => track.stop())
      wanted()
      this.stream = stream
      this.set('INITIALIZING')
      stream.getVideoTracks()[0].onended = () => {
        this.release()
        this.set('ERROR', t`La cámara se ha desconectado.`)
      }
      this.video.srcObject = stream
      await this.video.play()
      wanted()
      this.set('ACTIVE')
    } catch (e) {
      wanted() // what is there now belongs to a later start
      this.release()
      const { name, message } = e as Error
      const text = name === 'NotAllowedError' ? t`No tengo permiso para usar la cámara. Puedes darlo en el panel Tus datos.`
        : name === 'NotReadableError' ? t`Otra aplicación está usando la cámara.`
        : name === 'NotFoundError' ? t`No hay ninguna cámara conectada.` : message
      this.set('ERROR', text)
      throw new Error(text)
    }
  }

  stop(): void {
    this.turn++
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
