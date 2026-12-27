import * as THREE from 'three'

export const BARS = 64
/** Two triangles for each bar of the voice. */
export const BAR = Array.from({ length: BARS }, (_, i) => [0, 1, 2, 0, 2, 3].map((k) => i * 4 + k)).flat()

/** Always the same numbers, so the core does not change shape each time it opens. */
function dice(seed: number): () => number {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32
  }
}

const geometry = (position: number[], extra: Record<string, [number[], number]> = {}): THREE.BufferGeometry => {
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
  for (const [name, [data, size]] of Object.entries(extra)) g.setAttribute(name, new THREE.Float32BufferAttribute(data, size))
  return g
}

/** Pieces of a flat ring, each from one fraction of the turn to another. */
export function arcs(radius: number, width: number, pieces: [number, number][]): THREE.BufferGeometry {
  const out: number[] = []
  const at = (turn: number, r: number) => [Math.cos(turn * Math.PI * 2) * r, Math.sin(turn * Math.PI * 2) * r, 0]
  const [near, far] = [radius - width / 2, radius + width / 2]
  for (const [from, to] of pieces) {
    const steps = Math.max(1, Math.round((to - from) * 160))
    for (let i = 0; i < steps; i++) {
      const [a, b] = [i, i + 1].map((k) => from + ((to - from) * k) / steps)
      out.push(...at(a, near), ...at(a, far), ...at(b, far), ...at(a, near), ...at(b, far), ...at(b, near))
    }
  }
  return geometry(out)
}

/** The marks of a dial, longer every five. */
export function ticks(radius: number, count: number): THREE.BufferGeometry {
  const out: number[] = []
  for (let i = 0; i < count; i++) {
    const [length, width] = i % 5 ? [0.04, 0.0065] : [0.085, 0.012]
    out.push(...arcs(radius + length / 2, length, [[(i - width * 5) / count, (i + width * 5) / count]]).getAttribute('position').array)
  }
  return geometry(out)
}

/**
 * A sphere cut into bands of latitude, and each band into curved plates of different lengths, with some missing.
 * `dir` is where a plate goes when the shell opens, and `seed` a number of its own.
 */
export function plates(radius: number): { skin: THREE.BufferGeometry; outline: THREE.BufferGeometry }[] {
  const next = dice(7)
  const BANDS = 7
  return Array.from({ length: BANDS }, (_, band) => {
    const height = 150 / BANDS
    const [low, high] = [-75 + band * height + 1.5, -75 + (band + 1) * height - 1.5].map((d) => (d * Math.PI) / 180)
    const skin: number[] = [], line: number[] = [], skinDir: number[] = [], lineDir: number[] = [], skinSeed: number[] = [], lineSeed: number[] = []
    const point = (lat: number, lon: number) => [Math.cos(lat) * Math.cos(lon) * radius, Math.sin(lat) * radius, Math.cos(lat) * Math.sin(lon) * radius]
    const gap = 0.03 / Math.cos((low + high) / 2)
    const least = 0.35 / Math.cos((low + high) / 2)
    for (let lon = 0; lon < Math.PI * 2 - least / 2; ) {
      let end = lon + least * (1 + next() * 1.6)
      if (end > Math.PI * 2 - least) end = Math.PI * 2
      const [from, to, seed, missing] = [lon + gap, end - gap, next(), next() < 0.16]
      lon = end
      if (missing) continue
      const dir = point((low + high) / 2, (from + to) / 2).map((v) => v / radius)
      const steps = Math.ceil((to - from) / 0.12)
      const put = (to: number[], dirs: number[], seeds: number[], points: number[][]) => {
        for (const p of points) (to.push(...p), dirs.push(...dir), seeds.push(seed))
      }
      for (let i = 0; i < steps; i++) {
        const [a, b] = [i, i + 1].map((k) => from + ((to - from) * k) / steps)
        // Flat steps of up to ten degrees: at this size the eye sees a curve.
        const middle = (low + high) / 2
        for (const [d, u] of [[low, middle], [middle, high]]) put(skin, skinDir, skinSeed, [point(d, a), point(u, a), point(u, b), point(d, a), point(u, b), point(d, b)])
        put(line, lineDir, lineSeed, [point(low, a), point(low, b), point(high, a), point(high, b)])
      }
      const middle = (low + high) / 2
      for (const side of [from, to]) put(line, lineDir, lineSeed, [point(low, side), point(middle, side), point(middle, side), point(high, side)])
    }
    return { skin: geometry(skin, { dir: [skinDir, 3], seed: [skinSeed, 1] }), outline: geometry(line, { dir: [lineDir, 3], seed: [lineSeed, 1] }) }
  })
}

/** Points spread evenly between two spheres, each joined to its three nearest. `along` goes from one end of a link to the other. */
export function lattice(count: number, near: number, far: number): THREE.BufferGeometry {
  const next = dice(3)
  const points = Array.from({ length: count }, (_, i) => {
    const y = 1 - (2 * (i + 0.5)) / count
    const turn = i * Math.PI * (3 - Math.sqrt(5))
    const flat = Math.sqrt(1 - y * y)
    return new THREE.Vector3(Math.cos(turn) * flat, y, Math.sin(turn) * flat).multiplyScalar(near + next() * (far - near))
  })
  const links = new Set<string>()
  points.forEach((p, i) => {
    const closest = points.map((q, j) => ({ j, d: p.distanceTo(q) })).sort((a, b) => a.d - b.d).slice(1, 4)
    for (const { j } of closest) links.add([i, j].sort((a, b) => a - b).join())
  })
  const position: number[] = [], along: number[] = [], seed: number[] = []
  for (const link of links) {
    const [a, b] = link.split(',').map(Number)
    const s = next()
    position.push(...points[a], ...points[b])
    along.push(0, 1)
    seed.push(s, s)
  }
  return geometry(position, { along: [along, 1], seed: [seed, 1] })
}
