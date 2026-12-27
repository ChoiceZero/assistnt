import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import type { CoreState } from '../../shared/types'
import { player } from '../jarvis'
import { coreState, get, live } from '../store'
import { accent } from '../theme'
import { arcs, BAR, BARS, lattice, plates, ticks } from './shapes'

/** What each real state looks like. `open` separates the plates of the shell and `heat` turns it from the accent to orange. */
const LOOK: Record<CoreState, { spin: number; glow: number; pulse: number; open: number; heat: number }> = {
  idle: { spin: 0.25, glow: 0.65, pulse: 0.8, open: 0.03, heat: 0 },
  listening: { spin: 0.5, glow: 0.95, pulse: 2, open: 0.34, heat: 0 },
  processing: { spin: 1.4, glow: 0.85, pulse: 4, open: 0.2, heat: 0 },
  thinking: { spin: 2.4, glow: 1, pulse: 3, open: 0.14, heat: 0.12 },
  speaking: { spin: 0.7, glow: 1.1, pulse: 1.5, open: 0.08, heat: 0 },
  executing: { spin: 3.2, glow: 1.1, pulse: 6, open: 0.24, heat: 1 },
  error: { spin: 0.1, glow: 0.9, pulse: 8, open: 0.5, heat: 0 },
}
const BONES = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17]]

const SHARED = 'uniform vec3 tint; uniform vec3 hot; uniform float glow; uniform float time; uniform float open; uniform float heat; uniform float rush;'
/** The far side of the shell shows through, dimmer. A plate goes out before it changes colour: halfway, blue and orange make mauve. `warm` lights a plate now and then, more often the busier it is. */
const PLATE = `${SHARED} attribute vec3 dir; attribute float seed; varying float face; varying float warm;
  void main(){
    vec3 p = position + dir * open * (.3 + seed * .7);
    vec4 v = modelViewMatrix * vec4(p, 1.);
    face = dot(normalize(normalMatrix * normalize(position)), normalize(-v.xyz));
    warm = max(heat, smoothstep(.93 - rush * .25, 1., sin(time * .5 + seed * 60.)));
    gl_Position = projectionMatrix * v;
  }`
const plateColor = (alpha: string) => `${SHARED} varying float face; varying float warm;
  void main(){ gl_FragColor = vec4(warm < .5 ? tint : hot, (${alpha}) * glow * abs(1. - 2. * warm) * (1. + warm));
  #include <colorspace_fragment>
  }`

const HEART = `${SHARED} varying vec3 at; varying float rim;
  float hash(vec3 p){ p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
  float noise(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
    return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
      mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z); }`

function build(canvas: HTMLCanvasElement, light: boolean): () => void {
  // Adding light to a light background shows nothing.
  const blending = light ? THREE.NormalBlending : THREE.AdditiveBlending
  const strong = light ? 1.5 : 1
  /** A colour of styles.css, where the ones that are not the accent are. */
  const css = (name: string) => new THREE.Color(`rgb(${getComputedStyle(document.documentElement).getPropertyValue(name).trim().split(/\s+/).join(',')})`)
  const wrong = css('--stop')
  const orange = css('--hot')
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' })
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5))
  const scene = new THREE.Scene()
  const eye = new THREE.PerspectiveCamera(42, 1, 0.1, 50)
  eye.position.z = 8
  const color = new THREE.Color()
  const hot = orange.clone()
  const goal = new THREE.Color()
  const uniforms = { tint: { value: color }, hot: { value: hot }, glow: { value: 0.5 }, time: { value: 0 }, open: { value: 0 }, heat: { value: 0 }, rush: { value: 0 } }
  const trash: { dispose: () => void }[] = [renderer]
  const own = <T extends { dispose: () => void }>(thing: T): T => (trash.push(thing), thing)
  const shader = (vertexShader: string, fragmentShader: string, mix: THREE.Blending = blending, side: THREE.Side = THREE.DoubleSide) =>
    own(new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader, transparent: true, blending: mix, depthWrite: false, side }))

  const flat: { material: THREE.MeshBasicMaterial | THREE.LineBasicMaterial; opacity: number; hot?: boolean }[] = []
  const solid = (geometry: THREE.BufferGeometry, opacity: number, hot = false) => {
    const material = own(new THREE.MeshBasicMaterial({ transparent: true, opacity, blending, depthWrite: false, side: THREE.DoubleSide }))
    flat.push({ material, opacity, hot })
    return new THREE.Mesh(own(geometry), material)
  }

  const core = new THREE.Group()
  scene.add(core)

  // The heart burns: the one thing in the scene that is always orange.
  const halo = new THREE.Mesh(own(new THREE.PlaneGeometry(3.4, 3.4)), shader(
    'varying vec2 at; void main(){ at = uv * 2. - 1.; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    `${SHARED} varying vec2 at; void main(){ float d = max(0., 1. - length(at)); gl_FragColor = vec4(hot, pow(d, 3.) * ${light ? '.35' : '.6'} * glow);\n#include <colorspace_fragment>\n}`,
  ))
  const heart = new THREE.Mesh(own(new THREE.SphereGeometry(0.34, 48, 32)), shader(
    'varying vec3 at; varying float rim; void main(){ at = position * 9.; vec4 v = modelViewMatrix * vec4(position, 1.); rim = 1. - abs(dot(normalize(normalMatrix * normal), normalize(-v.xyz))); gl_Position = projectionMatrix * v; }',
    `${HEART} void main(){
      // Bent by its own noise, so it flows instead of showing spots.
      vec3 p = at + noise(at * .8 + time * .3) * 2.2 - vec3(0., time * .35, 0.);
      float n = noise(p) * .55 + noise(p * 2.1) * .3 + noise(p * 4.3) * .15;
      float fire = n * .85 + (1. - rim) * .4;
      vec3 ember = hot * ${light ? '1.7' : '1.'};
      vec3 c = mix(ember * vec3(.42, .3, .25), ember, smoothstep(.25, .6, fire));
      c = mix(c, vec3(1., .93, .78), smoothstep(.6, .98, fire) * .92);
      gl_FragColor = vec4(c * (.6 + .4 * min(1., glow)), 1.);
      #include <colorspace_fragment>
    }`, THREE.NormalBlending, THREE.FrontSide,
  ))
  core.add(halo, heart)

  // Thought: signals that run along the links. Faster and more of them the more it has to do.
  const nerves = new THREE.LineSegments(own(lattice(150, 0.46, 0.84)), shader(
    'attribute float along; attribute float seed; varying float a; varying float s; void main(){ a = along; s = seed; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    `${SHARED} varying float a; varying float s; void main(){
      float d = a * 1.6 - .3 - fract(time * (.25 + s * .3) + s * 9.);
      float signal = exp(-d * d * 60.) * step(s, .3 + rush * .7);
      gl_FragColor = vec4(mix(tint, hot, clamp(signal * 1.5 + heat, 0., 1.)), (.26 + signal * 1.2) * glow * ${strong.toFixed(1)});
      #include <colorspace_fragment>
    }`,
  ))
  core.add(nerves)

  // The shell: curved plates in bands that turn against each other, and come apart when it listens.
  const shell = new THREE.Group()
  shell.rotation.set(0.32, 0, 0.3)
  const fill = shader(PLATE, plateColor(light ? 'face > 0. ? .10 + pow(1. - face, 2.) * .18 : .04' : 'face > 0. ? .07 + pow(1. - face, 2.) * .22 : .03'))
  const edge = shader(PLATE, plateColor(`(face > 0. ? .75 : .16) * ${strong.toFixed(1)}`))
  const bands = plates(1.12).map(({ skin, outline }, i) => {
    const band = new THREE.Group()
    band.add(new THREE.Mesh(own(skin), fill), new THREE.LineSegments(own(outline), edge))
    shell.add(band)
    return { band, speed: (i % 2 ? -1 : 1) * (0.12 + (i % 3) * 0.07) }
  })
  core.add(shell)

  // Two hoops around the shell, like the rings of a gyroscope.
  const hoops = [{ r: 1.42, x: 1.2, y: 0.35, speed: 0.3 }, { r: 1.5, x: -1.05, y: -0.45, speed: -0.22 }].map(({ r, x, y, speed }) => {
    const hoop = new THREE.Group()
    hoop.rotation.set(x, y, 0)
    const ring = new THREE.Group()
    ring.add(solid(arcs(r, 0.008, [[0, 1]]), 0.4), solid(arcs(r, 0.03, [[0.02, 0.13], [0.52, 0.63]]), 0.65), solid(arcs(r, 0.05, [[0.3, 0.315]]), 0.95, true))
    hoop.add(ring)
    core.add(hoop)
    return { ring, speed }
  })

  // The dial faces whoever is looking. Sixty marks, and an orange hand on the second it is.
  const inner = solid(arcs(1.72, 0.012, [[0, 0.2], [0.25, 0.45], [0.5, 0.7], [0.75, 0.95]]), 0.55)
  const marks = solid(ticks(2, 60), 0.5)
  const outer = solid(arcs(2.16, 0.02, [[0.03, 0.22], [0.53, 0.72]]), 0.6)
  const hand = new THREE.Group()
  hand.add(solid(arcs(2.04, 0.17, [[0.2486, 0.2514]]), 1, true))
  core.add(inner, marks, outer, hand)

  // The ring of bars is the voice: orange when it is ours, the accent when it is the microphone.
  const bars = new Float32Array(BARS * 12)
  const barGeometry = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(bars, 3)).setIndex(BAR)
  const ring = solid(barGeometry, 0.85)
  ring.frustumCulled = false
  core.add(ring)
  const heights = new Float32Array(BARS)

  const dust = new Float32Array(260 * 3)
  for (let i = 0; i < 260; i++) {
    const r = 2.5 + Math.random() * 3.2
    const a = Math.random() * Math.PI * 2
    dust.set([Math.cos(a) * r, Math.sin(a) * r * 0.8, (Math.random() - 0.5) * 4], i * 3)
  }
  const dustGeometry = own(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(dust, 3)))
  const dustMaterial = own(new THREE.PointsMaterial({ size: 0.018, transparent: true, opacity: 0.4, blending, depthWrite: false }))
  const cloud = new THREE.Points(dustGeometry, dustMaterial)
  scene.add(cloud)

  // Tracked hands, drawn in the same space as the core.
  const hands = [0, 1].map(() => {
    const data = new Float32Array(BONES.length * 6)
    const geometry = own(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(data, 3)))
    const material = own(new THREE.LineBasicMaterial({ transparent: true, blending, depthWrite: false }))
    flat.push({ material, opacity: 0.9 })
    const mesh = new THREE.LineSegments(geometry, material)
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
  const now = { ...LOOK.idle }
  /** Its pieces fly in once, when it appears. */
  let away = calm.matches || !get().settings.ui.motion ? 0 : 1
  const draw = (at: number) => {
    frame = requestAnimationFrame(draw)
    if (at - then < 15) return // 60 fps is enough on fast monitors
    const dt = Math.min(0.1, (at - then) / 1000)
    then = at
    const s = get()
    const state = coreState(s)
    const { ui } = s.settings
    const { brightness } = ui
    const motion = calm.matches ? 0 : ui.motion
    for (const k of Object.keys(now) as (keyof typeof now)[]) now[k] += (LOOK[state][k] - now[k]) * Math.min(1, dt * 4)
    away = Math.max(0, away - dt / 1.4)
    phase += dt * now.pulse * motion
    color.lerp(state === 'error' ? goal.copy(wrong) : goal.setStyle(`rgb(${accent(ui, light).join(',')})`), Math.min(1, dt * 5))
    hot.lerp(state === 'error' ? wrong : orange, Math.min(1, dt * 5))
    const beat = 1 + Math.sin(phase * 2) * 0.07 * motion

    const voice = s.speaking ? player.sample() : null
    let energy = 0
    for (let i = 0; i < BARS; i++) {
      const mirrored = i < BARS / 2 ? i : BARS - 1 - i
      const target = voice ? voice[mirrored] / 255 : s.mic === 'on' ? live.level * (0.35 + 0.65 * Math.abs(Math.sin(i * 1.7 + at / 140))) : 0
      heights[i] += (target - heights[i]) * Math.min(1, dt * 18)
      energy += heights[i] / BARS
      const a = (i / BARS) * Math.PI * 2 - Math.PI / 2
      const [c, n] = [Math.cos(a), Math.sin(a)]
      const [r, l, w] = [1.76, 1.785 + heights[i] * 0.24, 0.018]
      bars.set([c * r + n * w, n * r - c * w, 0, c * r - n * w, n * r + c * w, 0, c * l - n * w, n * l + c * w, 0, c * l + n * w, n * l - c * w, 0], i * 12)
    }
    barGeometry.attributes.position.needsUpdate = true

    uniforms.glow.value = now.glow * brightness
    uniforms.time.value += dt * motion * (0.6 + now.spin * 0.5)
    uniforms.open.value = now.open + energy * 0.5 + away ** 3 * 3
    uniforms.heat.value = now.heat
    uniforms.rush.value = Math.min(1, now.spin / 2.4)
    for (const l of flat) {
      if (l.hot) l.material.color.copy(hot)
      else l.material.color.copy(color).lerp(hot, now.heat)
      l.material.opacity = Math.min(1, l.opacity * strong) * brightness * (0.6 + now.glow * 0.4) * (1 - away)
    }
    if (voice) (ring.material as THREE.MeshBasicMaterial).color.copy(hot)
    dustMaterial.color.copy(color)

    const step = now.spin * dt * motion
    for (const { band, speed } of bands) band.rotation.y += speed * step
    for (const { ring, speed } of hoops) ring.rotation.z += speed * step
    nerves.rotation.y += step * 0.22
    nerves.rotation.x += step * 0.08
    inner.rotation.z += step * 0.12
    outer.rotation.z -= step * 0.2
    hand.rotation.z = (-new Date().getSeconds() / 60) * Math.PI * 2
    cloud.rotation.z += 0.01 * dt * motion
    heart.scale.setScalar((beat + energy * 0.7) * (1 - away * 0.6))
    halo.scale.setScalar(beat + energy)
    core.scale.setScalar(core.scale.x + (live.coreScale - core.scale.x) * Math.min(1, dt * 8))

    // The scene leans towards the hand, or the pointer.
    const { cursor } = live
    core.rotation.y += ((cursor.x - 0.5) * 0.5 * motion - core.rotation.y) * Math.min(1, dt * 3)
    core.rotation.x += ((cursor.y - 0.5) * 0.35 * motion - core.rotation.x) * Math.min(1, dt * 3)

    const height = 2 * Math.tan((eye.fov * Math.PI) / 360) * 7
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
