import { HandLandmarker } from '@mediapipe/tasks-vision'
import type { RawHand } from './landmarks'

export type ToWorker = { type: 'init'; confidence: number } | { type: 'frame'; bitmap: ImageBitmap; at: number }
export type FromWorker =
  | { type: 'ready'; delegate: string }
  | { type: 'result'; hands: RawHand[]; at: number; ms: number }
  | { type: 'error'; message: string }
  /** MediaPipe reads the picture with WebGL, and WebKitGTK, the one of Linux, has none in workers. */
  | { type: 'unable' }

const WASM = '/wasm/vision_wasm_module_internal'

/** Which card draws here, or null without WebGL. */
function renderer(): string | null {
  const gl = new OffscreenCanvas(1, 1).getContext('webgl2')
  const name = gl && String(gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER))
  gl?.getExtension('WEBGL_lose_context')?.loseContext()
  return name
}

/** Without a real GPU, WebGL is emulated and slower than MediaPipe's own CPU path.
 * shortcut: WebKit does not say which card it is, so a Linux without one takes half a minute to start; ask the native side if that matters. */
const emulated = (name: string) => /swiftshader|llvmpipe|software|basic render/i.test(name)

/** Analyses pictures wherever it is: in a worker or, where that cannot be, in the page. */
export function detector(reply: (m: FromWorker) => void) {
  let landmarker: HandLandmarker | undefined
  let closed = false

  async function init(confidence: number): Promise<void> {
    const card = renderer()
    if (card === null) return reply({ type: 'unable' })
    // By hand, because in a page the library would ask for another version of these files. It takes the factory from there once.
    const { default: ModuleFactory } = await import(/* @vite-ignore */ `${WASM}.js`)
    const files = { wasmLoaderPath: '', wasmBinaryPath: `${WASM}.wasm` }
    for (const delegate of emulated(card) ? (['CPU'] as const) : (['GPU', 'CPU'] as const)) {
      try {
        Object.assign(self, { ModuleFactory })
        landmarker = await HandLandmarker.createFromOptions(files, {
          baseOptions: { modelAssetPath: '/hand_landmarker.task', delegate },
          canvas: new OffscreenCanvas(1, 1),
          runningMode: 'VIDEO', numHands: 2,
          minHandDetectionConfidence: confidence, minHandPresenceConfidence: confidence, minTrackingConfidence: confidence,
        })
        if (closed) return landmarker.close()
        // The first analysis compiles the GPU programs and can take seconds: do it before saying it works.
        const blank = new OffscreenCanvas(64, 64)
        blank.getContext('2d')
        landmarker.detectForVideo(blank.transferToImageBitmap(), 0)
        return reply({ type: 'ready', delegate })
      } catch (e) {
        landmarker?.close()
        landmarker = undefined
        if (delegate === 'CPU') throw e
      }
    }
  }

  return {
    async handle(m: ToWorker): Promise<void> {
      try {
        if (m.type === 'init') return await init(m.confidence)
        const start = performance.now()
        const r = landmarker!.detectForVideo(m.bitmap, m.at)
        m.bitmap.close()
        const hands = r.landmarks.map((landmarks, i) => ({ landmarks, label: r.handedness[i][0].categoryName, score: r.handedness[i][0].score }))
        reply({ type: 'result', hands, at: m.at, ms: performance.now() - start })
      } catch (e) {
        reply({ type: 'error', message: (e as Error).message || String(e) })
      }
    },
    /** A worker frees everything when it is terminated; the page has to say it. */
    close(): void {
      closed = true
      landmarker?.close()
    },
  }
}
