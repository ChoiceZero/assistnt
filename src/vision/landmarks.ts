export interface Point { x: number; y: number; z: number }
export interface RawHand { landmarks: Point[]; label: string; score: number }
export interface Hand {
  side: 'left' | 'right'
  score: number
  /** Mirrored like a selfie; x is scaled by the aspect ratio so distances are the same in every direction. */
  points: Point[]
  /** Palm centre, 0..1 of the frame. */
  palm: { x: number; y: number }
  /** Between the tips of thumb and index, 0..1 of the frame. */
  tip: { x: number; y: number }
  /** Wrist to middle knuckle: the unit for every measurement. */
  size: number
}

export const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)

interface Track { points: Point[]; at: number }

/** Turns raw detections into stable hands: discards bad ones, mirrors, normalises and smooths over time. */
export class LandmarkProcessor {
  private tracks = new Map<Hand['side'], Track>()

  constructor(public options: { confidence: number; smoothing: number }) {}

  process(raw: RawHand[], aspect: number, now: number): Hand[] {
    const hands: Hand[] = []
    const found: { score: number; points: Point[]; size: number; side: Hand['side'] }[] = []
    for (const r of [...raw].sort((a, b) => b.score - a.score)) {
      const ok = r.landmarks.length === 21 && r.score >= this.options.confidence &&
        r.landmarks.every((p) => Number.isFinite(p.x + p.y + p.z) && p.x > -0.3 && p.x < 1.3 && p.y > -0.3 && p.y < 1.3)
      if (!ok) continue
      const points = r.landmarks.map((p) => ({ x: (1 - p.x) * aspect, y: p.y, z: p.z * aspect }))
      const size = dist(points[0], points[9])
      if (size < 0.04) continue
      found.push({ score: r.score, points, size, side: r.label === 'Left' ? 'left' : 'right' })
    }
    const [a, b] = found.splice(2) && found
    if (a && a.side === b?.side) {
      // Two hands with the same label: each is the one that was closest and, if they are new, the less certain one is the other.
      const other = a.side === 'left' ? 'right' : 'left'
      const far = (h: typeof a, side: Hand['side']) => {
        const last = this.tracks.get(side)
        return last ? Math.hypot(last.points[0].x - h.points[0].x, last.points[0].y - h.points[0].y) : 0
      }
      const swapped = this.tracks.size === 2 && far(a, other) + far(b, a.side) < far(a, a.side) + far(b, other)
      ;(swapped ? a : b).side = other
    }
    for (const { score, points, size, side } of found) {
      const last = this.tracks.get(side)
      const jumped = last && Math.hypot(last.points[0].x - points[0].x, last.points[0].y - points[0].y) > size * 3
      if (last && !jumped && now - last.at < 300) {
        // Heavy smoothing when still, almost none when moving fast: steady cursor without lag.
        const dt = Math.max(1, now - last.at)
        points.forEach((p, i) => {
          const q = last.points[i]
          const speed = (dist(p, q) / size) * (33 / dt)
          const keep = (this.options.smoothing * 0.9) / (1 + speed * 12)
          const k = keep ** (dt / 33)
          p.x += (q.x - p.x) * k
          p.y += (q.y - p.y) * k
          p.z += (q.z - p.z) * k
        })
      }
      this.tracks.set(side, { points, at: now })
      const palm = [0, 5, 9, 13, 17].reduce((c, i) => ({ x: c.x + points[i].x / 5 / aspect, y: c.y + points[i].y / 5 }), { x: 0, y: 0 })
      const tip = { x: (points[4].x + points[8].x) / 2 / aspect, y: (points[4].y + points[8].y) / 2 }
      hands.push({ side, score, points, palm, tip, size: dist(points[0], points[9]) })
    }
    for (const [side, t] of this.tracks) if (now - t.at > 300) this.tracks.delete(side)
    return hands
  }

  reset(): void {
    this.tracks.clear()
  }
}
