import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision'
import type { RawHand } from './landmarks'

export type ToWorker = { type: 'init'; confidence: number } | { type: 'frame'; bitmap: ImageBitmap; at: number }
export type FromWorker =
  | { type: 'ready'; delegate: string }
  | { type: 'result'; hands: RawHand[]; at: number; ms: number }
  | { type: 'error'; message: string }

const reply = (m: FromWorker) => self.postMessage(m)
let landmarker: HandLandmarker | undefined

/** Without a real GPU, WebGL is emulated and slower than MediaPipe's own CPU path. */
function hasGpu(): boolean {
  const gl = new OffscreenCanvas(1, 1).getContext('webgl2')
  const name = gl && String(gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER))
  gl?.getExtension('WEBGL_lose_context')?.loseContext()
  return !!name && !/swiftshader|llvmpipe|software|basic render/i.test(name)
}

async function init(confidence: number): Promise<void> {
  const files = await FilesetResolver.forVisionTasks('/wasm', true)
  for (const delegate of hasGpu() ? (['GPU', 'CPU'] as const) : (['CPU'] as const)) {
    try {
      landmarker = await HandLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: '/hand_landmarker.task', delegate },
        ...(delegate === 'GPU' ? { canvas: new OffscreenCanvas(1, 1) } : {}),
        runningMode: 'VIDEO', numHands: 2,
        minHandDetectionConfidence: confidence, minHandPresenceConfidence: confidence, minTrackingConfidence: confidence,
      })
      // The first analysis compiles the GPU programs and can take seconds: do it before saying it works.
      const blank = new OffscreenCanvas(64, 64)
      blank.getContext('2d')
      landmarker.detectForVideo(blank.transferToImageBitmap(), 0)
      return reply({ type: 'ready', delegate })
    } catch (e) {
      if (delegate === 'CPU') throw e
    }
  }
}

self.onmessage = async ({ data }: MessageEvent<ToWorker>) => {
  try {
    if (data.type === 'init') return await init(data.confidence)
    const start = performance.now()
    const r = landmarker!.detectForVideo(data.bitmap, data.at)
    data.bitmap.close()
    const hands = r.landmarks.map((landmarks, i) => ({ landmarks, label: r.handedness[i][0].categoryName, score: r.handedness[i][0].score }))
    reply({ type: 'result', hands, at: data.at, ms: performance.now() - start })
  } catch (e) {
    reply({ type: 'error', message: (e as Error).message || String(e) })
  }
}
