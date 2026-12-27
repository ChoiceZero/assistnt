import type { Point, RawHand } from '../src/vision/landmarks'

export type Shape = 'open' | 'fist' | 'pinch'
/** A synthetic hand seen by a 4:3 camera, already in raw MediaPipe coordinates. */
export function hand(shape: Shape, x = 0.5, y = 0.6, label: 'Left' | 'Right' = 'Right', size = 0.2): RawHand {
  const p: Point[] = Array.from({ length: 21 }, () => ({ x: 0, y: 0, z: 0 }))
  const put = (i: number, dx: number, dy: number) => (p[i] = { x: dx, y: dy, z: 0 })
  put(0, 0, 0)
  ;[[1, -0.3, -0.25], [2, -0.5, -0.5], [3, -0.65, -0.75], [4, -0.8, -0.95]].forEach(([i, a, b]) => put(i, a, b))
  ;[5, 9, 13, 17].forEach((mcp, n) => {
    const fx = -0.3 + n * 0.2
    put(mcp, fx, -1)
    if (shape === 'open' || (shape === 'pinch' && n > 0)) [1.35, 1.6, 1.85].forEach((r, k) => put(mcp + 1 + k, fx * (1 + k * 0.1), -r))
    else {
      put(mcp + 1, fx, -1.3)
      put(mcp + 2, fx, -1.0)
      put(mcp + 3, fx, -0.72)
    }
  })
  if (shape === 'pinch') {
    put(6, -0.45, -1.3); put(7, -0.6, -1.35); put(8, -0.72, -1.25)
    put(3, -0.7, -0.95); put(4, -0.72, -1.15)
  }
  if (shape === 'fist') { put(3, -0.35, -0.8); put(4, -0.1, -0.9) }
  return { label, score: 0.95, landmarks: p.map((q) => ({ x: x + (q.x * size) / (4 / 3), y: y + q.y * size, z: 0 })) }
}
