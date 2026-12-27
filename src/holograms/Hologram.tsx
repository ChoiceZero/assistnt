import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import type { CoreState } from '../../shared/types'
import { player } from '../jarvis'
import { coreState, get, live } from '../store'
import { accent } from '../theme'

/** Turning speed, brightness and pulse of each real state. */
const LOOK: Record<CoreState, { spin: number; glow: number; pulse: number; color?: number }> = {
  idle: { spin: 0.25, glow: 0.55, pulse: 0.8 },
  listening: { spin: 0.5, glow: 0.9, pulse: 2 },
  processing: { spin: 1.4, glow: 0.8, pulse: 4 },
  thinking: { spin: 2.4, glow: 1, pulse: 3 },
  speaking: { spin: 0.7, glow: 1.1, pulse: 1.5 },
  executing: { spin: 3.2, glow: 1.1, pulse: 6, color: 0x5fffd0 },
  error: { spin: 0.1, glow: 0.9, pulse: 8, color: 0xff5a4d },
}
/** The same two on a light background. */
const DARKER = { executing: 0x00806a, error: 0xc8281a } as Partial<Record<CoreState, number>>
const BONES = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17]]
const BARS = 64

/** Points around a circle, broken into arcs. */
function arcs(radius: number, parts: number, fill: number): THREE.BufferGeometry {
  const points: THREE.Vector3[] = []
  const steps = 180
  for (let i = 0; i < steps; i++) {
    if (((i / steps) * parts) % 1 > fill) continue
    for (const a of [i, i + 1]) points.push(new THREE.Vector3(Math.cos((a / steps) * Math.PI * 2) * radius, Math.sin((a / steps) * Math.PI * 2) * radius, 0))
  }
  return new THREE.BufferGeometry().setFromPoints(points)
}

function ticks(radius: number, count: number, length: number): THREE.BufferGeometry {
  const points: THREE.Vector3[] = []
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2
    const l = i % 10 === 0 ? length * 2 : length
    points.push(new THREE.Vector3(Math.cos(a) * radius, Math.sin(a) * radius, 0), new THREE.Vector3(Math.cos(a) * (radius + l), Math.sin(a) * (radius + l), 0))
  }
  return new THREE.BufferGeometry().setFromPoints(points)
}

function build(canvas: HTMLCanvasElement, light: boolean): () => void {
  // Adding light to a light background shows nothing.
  const blending = light ? THREE.NormalBlending : THREE.AdditiveBlending
  const strong = light ? 1.5 : 1
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' })
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5))
  const scene = new THREE.Scene()
  const eye = new THREE.PerspectiveCamera(42, 1, 0.1, 50)
  eye.position.z = 7
  const color = new THREE.Color()
  const goal = new THREE.Color()
  const trash: { dispose: () => void }[] = [renderer]
  const line = (geometry: THREE.BufferGeometry, opacity: number) => {
    const material = new THREE.LineBasicMaterial({ transparent: true, opacity, blending, depthWrite: false })
    trash.push(geometry, material)
    lines.push({ material, opacity })
    return new THREE.LineSegments(geometry, material)
  }
  const lines: { material: THREE.LineBasicMaterial; opacity: number }[] = []

  const core = new THREE.Group()
  scene.add(core)
  const ico = new THREE.IcosahedronGeometry(0.62, 1)
  const cage = line(new THREE.WireframeGeometry(ico), 0.55)
  const shell = line(new THREE.WireframeGeometry(new THREE.IcosahedronGeometry(0.9, 2)), 0.13)
  core.add(cage, shell)

  // Lit from the rim, like a lens.
  const lens = new THREE.ShaderMaterial({
    uniforms: { tint: { value: color }, glow: { value: 0.5 } },
    vertexShader: 'varying float rim; void main(){ vec3 n = normalize(normalMatrix * normal); vec4 p = modelViewMatrix * vec4(position,1.); rim = 1. - abs(dot(n, normalize(-p.xyz))); gl_Position = projectionMatrix * p; }',
    fragmentShader: 'uniform vec3 tint; uniform float glow; varying float rim; void main(){ float c = pow(1. - rim, 5.) * 1.3 + pow(rim, 2.5) * .55; gl_FragColor = vec4(mix(tint, vec3(1.), pow(1. - rim, 9.)) * c * glow, c * glow);' + (light ? 'gl_FragColor = vec4(mix(tint, vec3(1.), pow(1. - rim, 9.) * .7), min(1., c * glow));' : '') + ' }',
    transparent: true, blending, depthWrite: false,
  })
  const sphere = new THREE.SphereGeometry(0.44, 40, 28)
  trash.push(ico, sphere, lens)
  const heart = new THREE.Mesh(sphere, lens)
  core.add(heart)

  const rings = [
    { mesh: line(arcs(1.2, 3, 0.82), 0.75), speed: 0.5, tilt: 0 },
    { mesh: line(arcs(1.27, 8, 0.4), 0.5), speed: -0.8, tilt: 0 },
    { mesh: line(ticks(1.78, 120, 0.05), 0.4), speed: 0.12, tilt: 0 },
    { mesh: line(arcs(1.98, 2, 0.62), 0.5), speed: -0.3, tilt: 0 },
    { mesh: line(arcs(1.5, 1, 1), 0.28), speed: 0.35, tilt: 1.15 },
    { mesh: line(arcs(1.5, 1, 1), 0.28), speed: -0.35, tilt: -1.15 },
  ]
  rings.forEach((r) => {
    r.mesh.rotation.x = r.tilt
    core.add(r.mesh)
  })

  // The ring of bars is the voice: ours while speaking, the microphone otherwise.
  const bars = new Float32Array(BARS * 6)
  const barGeometry = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(bars, 3))
  const barLines = line(barGeometry, 0.85)
  barLines.frustumCulled = false
  core.add(barLines)
  const heights = new Float32Array(BARS)

  const dust = new Float32Array(260 * 3)
  for (let i = 0; i < 260; i++) {
    const r = 2.3 + Math.random() * 3.2
    const a = Math.random() * Math.PI * 2
    dust.set([Math.cos(a) * r, Math.sin(a) * r * 0.8, (Math.random() - 0.5) * 4], i * 3)
  }
  const dustGeometry = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(dust, 3))
  const dustMaterial = new THREE.PointsMaterial({ size: 0.018, transparent: true, opacity: 0.5, blending, depthWrite: false })
  trash.push(dustGeometry, dustMaterial)
  const cloud = new THREE.Points(dustGeometry, dustMaterial)
  scene.add(cloud)

  // Tracked hands, drawn in the same space as the core.
  const hands = [0, 1].map(() => {
    const data = new Float32Array(BONES.length * 6)
    const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(data, 3))
    const mesh = line(geometry, 0.9)
    mesh.frustumCulled = false
    scene.add(mesh)
    return { data, geometry, mesh }
  })

  const resize = () => {
    const { clientWidth: w, clientHeight: h } = canvas
    renderer.setSize(w, h, false)
    eye.aspect = w / Math.max(1, h)
    eye.updateProjectionMatrix()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(canvas)
  resize()

  const calm = matchMedia('(prefers-reduced-motion: reduce)')
  let frame = 0
  let then = performance.now()
  let phase = 0
  let spin = 0.25
  const draw = (now: number) => {
    frame = requestAnimationFrame(draw)
    if (now - then < 15) return // 60 fps is enough on fast monitors
    const dt = Math.min(0.1, (now - then) / 1000)
    then = now
    const s = get()
    const state = coreState(s)
    const look = LOOK[state]
    const { ui } = s.settings
    const { brightness } = ui
    const motion = calm.matches ? 0 : s.settings.ui.motion
    spin += (look.spin - spin) * Math.min(1, dt * 4)
    phase += dt * look.pulse * motion
    const fixed = light ? DARKER[state] : look.color
    if (fixed) goal.set(fixed)
    else goal.setStyle(`rgb(${accent(ui, light).join(',')})`)
    color.lerp(goal, Math.min(1, dt * 5))
    const beat = 1 + Math.sin(phase * 2) * 0.12 * motion

    lens.uniforms.glow.value = look.glow * brightness * beat
    for (const l of lines) {
      l.material.color.copy(color)
      l.material.opacity = Math.min(1, l.opacity * strong) * brightness * (0.6 + look.glow * 0.4)
    }
    dustMaterial.color.copy(color)
    for (const r of rings) r.mesh.rotation.z += r.speed * spin * dt * motion
    cage.rotation.y += spin * 0.6 * dt * motion
    cage.rotation.x += spin * 0.25 * dt * motion
    shell.rotation.y -= spin * 0.2 * dt * motion
    cloud.rotation.z += 0.01 * dt * motion

    const voice = s.speaking ? player.sample() : null
    let energy = 0
    for (let i = 0; i < BARS; i++) {
      const mirrored = i < BARS / 2 ? i : BARS - 1 - i
      const target = voice ? voice[mirrored] / 255 : s.mic === 'on' ? live.level * (0.35 + 0.65 * Math.abs(Math.sin(i * 1.7 + now / 140))) : 0
      heights[i] += (target - heights[i]) * Math.min(1, dt * 18)
      energy += heights[i] / BARS
      const a = (i / BARS) * Math.PI * 2 - Math.PI / 2
      const r = 1.36
      const l = 0.02 + heights[i] * 0.34
      bars.set([Math.cos(a) * r, Math.sin(a) * r, 0, Math.cos(a) * (r + l), Math.sin(a) * (r + l), 0], i * 6)
    }
    barGeometry.attributes.position.needsUpdate = true
    heart.scale.setScalar(beat + energy * 0.5)
    const size = core.scale.x + (live.coreScale - core.scale.x) * Math.min(1, dt * 8)
    core.scale.setScalar(size)

    // The scene leans towards the hand, or the pointer.
    const { cursor } = live
    core.rotation.y += ((cursor.x - 0.5) * 0.5 * motion - core.rotation.y) * Math.min(1, dt * 3)
    core.rotation.x += ((cursor.y - 0.5) * 0.35 * motion - core.rotation.x) * Math.min(1, dt * 3)

    const height = 2 * Math.tan((eye.fov * Math.PI) / 360) * 6
    hands.forEach(({ data, geometry, mesh }, n) => {
      const hand = live.hands[n]
      mesh.visible = !!hand
      if (!hand) return
      BONES.forEach(([a, b], i) => {
        for (const [k, p] of [hand.points[a], hand.points[b]].entries()) {
          data.set([(p.x / live.aspect - 0.5) * height * eye.aspect, (0.5 - p.y) * height, 1 - p.z * 3], i * 6 + k * 3)
        }
      })
      geometry.attributes.position.needsUpdate = true
    })
    renderer.render(scene, eye)
  }
  frame = requestAnimationFrame(draw)
  return () => {
    cancelAnimationFrame(frame)
    observer.disconnect()
    trash.forEach((t) => t.dispose())
  }
}

export function Hologram({ light }: { light: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => build(canvas.current!, light), [light])
  return <canvas ref={canvas} className="hologram" aria-hidden="true" />
}
