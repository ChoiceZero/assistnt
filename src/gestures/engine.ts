import type { Gesture, Settings } from '../../shared/types'
import { dist, type Hand, type Point } from '../vision/landmarks'

export type GestureEvent =
  | { type: 'gesture:open-palm'; x: number; y: number }
  | { type: 'gesture:closed-fist' }
  | { type: 'gesture:pinch-start'; x: number; y: number }
  | { type: 'gesture:move'; source: 'pinch' | 'swipe'; dx: number; dy: number; x: number; y: number }
  | { type: 'gesture:pinch-end'; x: number; y: number; tap: boolean }
  | { type: 'gesture:two-hands-spread'; ratio: number }
  | { type: 'gesture:two-hands-contract'; ratio: number }
  /** Tracking was lost in the middle of something: undo nothing, execute nothing. */
  | { type: 'gesture:cancel' }

export type Config = Pick<Settings['gestures'], 'pinchOn' | 'dwellMs' | 'cooldownMs' | 'moveSpeed' | 'active' | 'confidence'>
type Pose = 'open' | 'fist' | 'pinch' | 'none'

const LOST_MS = 250
const PINCH_MS = 70
const TAP_MS = 500

/** Angle at b, in degrees: 180 is a straight finger. */
function angle(a: Point, b: Point, c: Point): number {
  const u = { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z }
  const v = { x: c.x - b.x, y: c.y - b.y, z: c.z - b.z }
  const cos = (u.x * v.x + u.y * v.y + u.z * v.z) / (Math.hypot(u.x, u.y, u.z) * Math.hypot(v.x, v.y, v.z) || 1)
  return (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI
}

/** Shape of one hand from joint angles and distances relative to its own size, never from its position. */
export function measure(h: Hand): { extended: number; curled: number; pinch: number; indexOut: boolean } {
  const p = h.points
  let extended = 0
  let curled = 0
  for (const mcp of [5, 9, 13, 17]) {
    const bend = angle(p[mcp], p[mcp + 1], p[mcp + 3])
    const reach = dist(p[mcp + 3], p[0]) / dist(p[mcp + 1], p[0])
    if (bend > 150 && reach > 1.05) extended++
    else if (bend < 120 && reach < 1.05) curled++
  }
  return { extended, curled, pinch: dist(p[4], p[8]) / h.size, indexOut: dist(p[8], p[0]) / h.size > 1.1 }
}

interface HandState {
  hand: Hand
  seen: number
  pose: Pose
  /** Pose being considered and since when. */
  candidate: Pose
  since: number
  /** The pose already fired and must be released first. */
  fired: boolean
  pinchAt: number
  travelled: number
  /** Where the fingers were the last time they moved something. */
  grip: { x: number; y: number }
  trail: { x: number; y: number; t: number }[]
}

/** Detection, validation (dwell and hysteresis), confirmation, execution and release, with no DOM or camera. */
export class GestureEngine {
  current: Gesture | null = null
  /** The hand in command, which the cursor follows. */
  lead: Hand | null = null
  private hands = new Map<Hand['side'], HandState>()
  private cooldown = new Map<string, number>()
  private span: { base: number; at: number } | null = null

  constructor(public config: Config) {}

  update(hands: Hand[], now: number): GestureEvent[] {
    const out: GestureEvent[] = []
    this.current = this.lead = null
    // Before looking at the new frame: a hand that comes back after too long is a new hand.
    for (const [side, s] of this.hands) {
      if (now - s.seen <= LOST_MS) continue
      if (s.pinchAt) out.push({ type: 'gesture:cancel' })
      this.hands.delete(side)
      this.span = null
    }
    for (const h of hands) if (h.score >= this.config.confidence) this.track(h, now)
    const visible = [...this.hands.values()].filter((s) => s.seen === now)
    if (visible.length === 2 && this.twoHands(visible[0], visible[1], now, out)) return out
    if (this.hands.size < 2) this.span = null
    // One hand commands at a time: the one already pinching, even while out of sight for a moment, or the most certain.
    const lead = [...this.hands.values()].find((s) => s.pinchAt) ?? visible.sort((a, b) => b.hand.score - a.hand.score)[0]
    if (lead?.seen !== now) return out
    this.lead = lead.hand
    this.oneHand(lead, now, out)
    return out
  }

  reset(): GestureEvent[] {
    const busy = [...this.hands.values()].some((s) => s.pinchAt)
    this.hands.clear()
    this.span = this.current = this.lead = null
    return busy ? [{ type: 'gesture:cancel' }] : []
  }

  private track(hand: Hand, now: number): void {
    const old = this.hands.get(hand.side)
    const m = measure(hand)
    // Hysteresis: opening a pinch takes clearly more than closing it.
    const pinching = m.pinch < this.config.pinchOn * (old?.pose === 'pinch' ? 1.6 : 1) && (m.indexOut || old?.pose === 'pinch') && m.curled < 4
    const pose: Pose = pinching ? 'pinch' : m.extended === 4 && m.pinch > 0.6 ? 'open' : m.curled === 4 ? 'fist' : 'none'
    const s: HandState = old ?? { hand, seen: now, pose: 'none', candidate: 'none', since: now, fired: false, pinchAt: 0, travelled: 0, grip: hand.tip, trail: [] }
    s.hand = hand
    s.seen = now
    if (pose !== s.candidate) {
      s.candidate = pose
      s.since = now
    }
    // Debounce: a pose must last a moment before it counts, and also before it stops counting.
    if (now - s.since >= PINCH_MS && s.pose !== pose) {
      s.pose = pose
      s.fired = false
    }
    s.trail = [...s.trail, { ...hand.palm, t: now }].filter((p) => now - p.t <= 220)
    this.hands.set(hand.side, s)
  }

  private ready = (g: string, now: number) => now >= (this.cooldown.get(g) ?? 0)
  private rest = (g: string, now: number) => this.cooldown.set(g, now + this.config.cooldownMs)

  private twoHands(a: HandState, b: HandState, now: number, out: GestureEvent[]): boolean {
    // Both open or both pinching. Anything else is two unrelated hands.
    if (a.pose !== b.pose || (a.pose !== 'open' && a.pose !== 'pinch')) {
      this.span = null
      return false
    }
    for (const s of [a, b]) {
      if (s.pinchAt) out.push({ type: 'gesture:cancel' })
      s.pinchAt = 0
      s.fired = true // releasing two hands must not open the menu
    }
    const gap = Math.max(0.05, Math.hypot(a.hand.palm.x - b.hand.palm.x, a.hand.palm.y - b.hand.palm.y))
    if (!this.span) this.span = { base: gap, at: now }
    if (now - this.span.at < PINCH_MS * 2) return true
    const ratio = gap / this.span.base
    const gesture = ratio > 1.06 ? 'TWO_HANDS_SPREAD' : ratio < 0.94 ? 'TWO_HANDS_CONTRACT' : null
    if (!gesture) return true
    this.span.base = gap
    if (!this.config.active[gesture]) return true
    this.current = gesture
    out.push({ type: gesture === 'TWO_HANDS_SPREAD' ? 'gesture:two-hands-spread' : 'gesture:two-hands-contract', ratio })
    return true
  }

  private oneHand(s: HandState, now: number, out: GestureEvent[]): void {
    const { active, dwellMs, moveSpeed } = this.config
    const { tip } = s.hand
    if (s.pose === 'pinch' && active.PINCH) {
      this.current = 'PINCH'
      if (!s.pinchAt && s.fired) return // what is left of a gesture with both hands
      if (!s.pinchAt) {
        s.pinchAt = now
        s.travelled = 0
        s.grip = tip
        out.push({ type: 'gesture:pinch-start', ...tip })
        return
      }
      if (s.candidate !== 'pinch') return // fingers are opening: that is not a drag
      const dx = tip.x - s.grip.x
      const dy = tip.y - s.grip.y
      s.grip = tip
      s.travelled += Math.hypot(dx, dy)
      out.push({ type: 'gesture:move', source: 'pinch', dx, dy, ...tip })
      return
    }
    if (s.pinchAt) {
      // Still pinching means the gesture was turned off halfway.
      if (s.pose === 'pinch') out.push({ type: 'gesture:cancel' })
      else out.push({ type: 'gesture:pinch-end', ...tip, tap: now - s.pinchAt < TAP_MS && s.travelled < 0.04 })
      s.pinchAt = 0
      s.fired = true
      s.trail = []
      return
    }

    const first = s.trail[0]
    const elapsed = first ? now - first.t : 0
    const dx = first ? s.hand.palm.x - first.x : 0
    const dy = first ? s.hand.palm.y - first.y : 0
    const speed = elapsed > 90 ? Math.hypot(dx, dy) / (elapsed / 1000) : 0

    if (s.pose === 'open') {
      const axis = Math.abs(dx) > 2 * Math.abs(dy) ? 'HORIZONTAL_MOVE' : Math.abs(dy) > 2 * Math.abs(dx) ? 'VERTICAL_MOVE' : null
      if (speed > moveSpeed && axis) {
        s.since = now // a moving palm is not asking for the menu
        this.current = axis
        if (active[axis] && this.ready('MOVE', now)) {
          this.rest('MOVE', now)
          const h = axis === 'HORIZONTAL_MOVE'
          out.push({ type: 'gesture:move', source: 'swipe', dx: h ? Math.sign(dx) * 0.2 : 0, dy: h ? 0 : Math.sign(dy) * 0.2, ...s.hand.palm })
        }
        return
      }
      this.current = 'OPEN_PALM'
    } else if (s.pose === 'fist') this.current = 'CLOSED_FIST'
    else return

    const gesture = this.current as 'OPEN_PALM' | 'CLOSED_FIST'
    if (speed > moveSpeed * 0.4) s.since = Math.max(s.since, now - dwellMs / 2)
    if (s.fired || !active[gesture] || now - s.since < dwellMs || !this.ready(gesture, now)) return
    s.fired = true
    this.rest(gesture, now)
    out.push(gesture === 'OPEN_PALM' ? { type: 'gesture:open-palm', ...s.hand.palm } : { type: 'gesture:closed-fist' })
  }
}
