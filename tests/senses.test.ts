import { describe, expect, it, vi } from 'vitest'
import { defaults } from '../shared/settings'
import { GestureEngine, type GestureEvent } from '../src/gestures/engine'
import { CameraManager } from '../src/vision/camera'
import { LandmarkProcessor, type RawHand } from '../src/vision/landmarks'
import { RATE, toWav, Vad } from '../src/voice/vad'
import { hand, type Shape } from './hands'

const ASPECT = 4 / 3
function rig(change: Partial<typeof defaults.gestures> = {}) {
  const config = { ...structuredClone(defaults.gestures), ...change }
  const processor = new LandmarkProcessor(config)
  const engine = new GestureEngine(config)
  let now = 1000
  const events: GestureEvent[] = []
  const skip = (ms: number) => void (now += ms)
  /** Plays frames at 30 fps; `t` goes from 0 to 1. */
  const play = (ms: number, frame: (t: number) => RawHand[]) => {
    const steps = Math.round(ms / 33)
    const from = events.length
    for (let i = 0; i < steps; i++) events.push(...engine.update(processor.process(frame(i / steps), ASPECT, (now += 33)), now))
    return events.slice(from).map((e) => e.type)
  }
  return { play, skip, events, engine, config }
}
const still = (s: Shape) => () => [hand(s)]

describe('LandmarkProcessor', () => {
  const make = (smoothing = 0.5) => new LandmarkProcessor({ confidence: 0.6, smoothing })
  it('refleja la imagen como un espejo', () => {
    const [h] = make().process([hand('open', 0.2)], ASPECT, 0)
    expect(h.palm.x).toBeGreaterThan(0.75)
    expect(h.points).toHaveLength(21)
  })
  it('descarta manos dudosas o imposibles', () => {
    const bad = hand('open')
    bad.landmarks[3].x = NaN
    expect(make().process([bad, { ...hand('open'), score: 0.4 }, { ...hand('open'), landmarks: [] }], ASPECT, 0)).toEqual([])
  })
  it('separa dos manos con la misma etiqueta', () => {
    const hands = make().process([hand('open', 0.3), { ...hand('open', 0.7), score: 0.8 }], ASPECT, 0)
    expect(hands.map((h) => h.side).sort()).toEqual(['left', 'right'])
  })
  it('dos manos con la misma etiqueta no se cambian al variar la confianza', () => {
    const p = make()
    const both = (a: number, b: number) => [{ ...hand('open', 0.3), score: a }, { ...hand('open', 0.7), score: b }]
    const left = (h: ReturnType<typeof p.process>) => h.find((x) => x.side === 'left')!.palm.x > 0.5
    const before = left(p.process(both(0.9, 0.8), ASPECT, 0))
    expect(left(p.process(both(0.8, 0.9), ASPECT, 33))).toBe(before)
  })
  it('filtra el temblor pero sigue un movimiento rápido', () => {
    const p = make(0.8)
    const xs: number[] = []
    for (let i = 0; i < 60; i++) xs.push(p.process([hand('open', 0.5 + (i % 2 ? 0.002 : -0.002))], ASPECT, i * 33)[0].palm.x)
    expect(Math.abs(xs[59] - xs[58])).toBeLessThan(0.002)
    const moved = p.process([hand('open', 0.3)], ASPECT, 60 * 33)[0].palm.x
    expect(Math.abs(moved - (xs[59] + 0.2))).toBeLessThan(0.05)
  })
})

describe('GestureEngine', () => {
  it('mano abierta: una vez, tras el tiempo de validación', () => {
    const r = rig()
    expect(r.play(200, still('open'))).toEqual([])
    expect(r.play(1500, still('open'))).toEqual(['gesture:open-palm'])
  })
  it('puño: una vez', () => expect(rig().play(1500, still('fist'))).toEqual(['gesture:closed-fist']))
  it('pinza corta: pulsación', () => {
    const r = rig()
    r.play(250, still('pinch'))
    r.play(250, still('open'))
    expect(r.events.filter((e) => e.type !== 'gesture:move')).toMatchObject([{ type: 'gesture:pinch-start' }, { type: 'gesture:pinch-end', tap: true }])
  })
  it('pinza mantenida: arrastra en el sentido del espejo', () => {
    const r = rig()
    r.play(300, still('pinch'))
    r.play(600, (t) => [hand('pinch', 0.5 - t * 0.2, 0.6)])
    r.play(200, () => [hand('open', 0.3)])
    const dx = r.events.reduce((sum, e) => sum + (e.type === 'gesture:move' ? e.dx : 0), 0)
    expect(dx).toBeGreaterThan(0.12)
    expect(r.events.find((e) => e.type === 'gesture:pinch-end')).toMatchObject({ tap: false })
  })
  it.each([
    ['horizontal', (t: number) => hand('open', 0.8 - t * 0.6), { dx: 0.2, dy: 0 }],
    ['vertical', (t: number) => hand('open', 0.5, 0.9 - t * 0.5), { dx: 0, dy: -0.2 }],
  ])('barrido %s, sin abrir el menú', (_, frame, move) => {
    const r = rig()
    r.play(300, (t) => [frame(t)])
    expect(r.events).toMatchObject([{ type: 'gesture:move', source: 'swipe', ...move }])
  })
  it.each([
    ['separándose', 0.1, 'gesture:two-hands-spread'],
    ['acercándose', -0.1, 'gesture:two-hands-contract'],
  ])('dos manos %s', (_, step, type) => {
    const types = rig().play(1000, (t) => [hand('open', 0.3 - t * step, 0.6, 'Left'), hand('open', 0.7 + t * step, 0.6, 'Right')])
    expect(types.length).toBeGreaterThan(0)
    expect(new Set(types)).toEqual(new Set([type]))
  })
  it('dos manos quietas no hacen nada', () => expect(rig().play(1500, () => [hand('open', 0.3, 0.6, 'Left'), hand('open', 0.7, 0.6, 'Right')])).toEqual([]))
  it('dos manos muy juntas y quietas tampoco', () => {
    const r = rig()
    expect(r.play(1500, () => [hand('open', 0.49, 0.6, 'Left'), hand('open', 0.51, 0.6, 'Right')])).toEqual([])
  })
  it('después de un gesto con dos manos, la que sigue en pinza no agarra nada hasta soltarse', () => {
    const r = rig()
    r.play(600, () => [hand('pinch', 0.3, 0.6, 'Left'), hand('pinch', 0.7, 0.6, 'Right')])
    const from = r.events.length
    r.play(900, () => [hand('pinch', 0.7, 0.6, 'Right')])
    expect(r.events.slice(from).filter((e) => e.type === 'gesture:pinch-start')).toEqual([])
  })
  it('un hueco entre imágenes no hace saltar lo que se arrastra', () => {
    const r = rig()
    r.play(400, still('pinch'))
    const from = r.events.length
    r.skip(200)
    r.play(66, still('pinch'))
    for (const e of r.events.slice(from)) if (e.type === 'gesture:move') expect(Math.hypot(e.dx, e.dy)).toBeLessThan(0.01)
  })
  it('perder la mano en mitad de un arrastre cancela', () => {
    const r = rig()
    r.play(400, still('pinch'))
    expect(r.play(600, () => [])).toEqual(['gesture:cancel'])
  })
  it('una mano que vuelve tarde es otra mano', () => {
    const r = rig()
    r.play(400, still('pinch'))
    r.skip(400)
    expect(r.play(33, still('pinch'))).toEqual(['gesture:cancel'])
  })
  it('desactivar la pinza a medias cancela, no pulsa', () => {
    const r = rig()
    r.play(200, still('pinch'))
    r.config.active.PINCH = false
    expect(r.play(100, still('pinch'))).toEqual(['gesture:cancel'])
  })
  it('una mano oculta un instante no cede su arrastre a la otra', () => {
    const r = rig()
    const [left, right] = [hand('pinch', 0.3, 0.6, 'Left'), hand('pinch', 0.7, 0.6, 'Right')]
    r.play(300, () => [left])
    expect(r.engine.lead?.side).toBe('left')
    expect(r.play(200, () => [right])).toEqual([])
    expect(r.play(300, () => [right])[0]).toBe('gesture:cancel')
    expect(r.engine.lead?.side).toBe('right')
  })
  it('una pose de un solo fotograma no cuenta', () => {
    const r = rig()
    r.play(1000, (t) => [hand(Math.round(t * 30) % 6 === 0 ? 'fist' : 'open', 0.5)])
    expect(r.events.every((e) => e.type === 'gesture:open-palm')).toBe(true)
  })
  it('respeta los gestos desactivados', () => {
    const active = { ...defaults.gestures.active, OPEN_PALM: false }
    expect(rig({ active }).play(1500, still('open'))).toEqual([])
  })
  it('no depende del tamaño de la mano ni de su posición', () => {
    for (const [x, size] of [[0.25, 0.1], [0.7, 0.32]]) expect(rig().play(800, () => [hand('open', x, 0.7, 'Right', size)])).toEqual(['gesture:open-palm'])
  })
})

it('apagar la cámara anula un encendido a medias', async () => {
  const track = { stop: vi.fn(), onended: null }
  let grant = (_: unknown) => {}
  vi.stubGlobal('document', { body: { append: () => {} }, createElement: () => ({ play: async () => {} }) })
  vi.stubGlobal('navigator', { mediaDevices: { enumerateDevices: async () => [{ kind: 'videoinput' }], getUserMedia: () => new Promise((ok) => (grant = ok)) } })
  const camera = new CameraManager(() => {})
  const starting = camera.start({ deviceId: '', width: 640, fps: 30 })
  await Promise.resolve()
  await Promise.resolve()
  camera.stop()
  grant({ getTracks: () => [track], getVideoTracks: () => [track] })
  await expect(starting).rejects.toThrow('apagado')
  expect(track.stop).toHaveBeenCalled()
  expect(camera.state).toBe('DISABLED')
  vi.unstubAllGlobals()
})

describe('Vad', () => {
  const noise = (amp: number) => Float32Array.from({ length: 512 }, () => (Math.random() * 2 - 1) * amp)
  const run = (vad: Vad, ms: number, amp: number, strict = false) => Array.from({ length: Math.round(ms / 32) }, () => vad.push(noise(amp), strict)).filter((e) => e !== null)
  const make = () => new Vad({ sensitivity: 0.5, silenceMs: 800 })
  it('recorta una frase entre silencios, con su comienzo', () => {
    const vad = make()
    expect(run(vad, 2000, 0.001)).toEqual([])
    expect(run(vad, 1000, 0.1)).toMatchObject([{ type: 'start' }])
    const [end] = run(vad, 1200, 0.001)
    expect(end.type).toBe('end')
    const seconds = (end as { audio: Float32Array }).audio.length / RATE
    expect(seconds).toBeGreaterThan(1.8)
    expect(seconds).toBeLessThan(2.4)
  })
  it('no salta con un clic ni con un ventilador constante', () => {
    const vad = make()
    run(vad, 1000, 0.001)
    expect(run(vad, 60, 0.3)).toEqual([])
    const fan = make()
    run(fan, 60_000, 0.012)
    expect(run(fan, 5000, 0.012)).toEqual([])
  })
  it('exige más mientras JARVIS habla', () => {
    const vad = make()
    run(vad, 1000, 0.001)
    expect(run(vad, 130, 0.1, true)).toEqual([])
  })
  it('escribe un WAV correcto', () => {
    const v = new DataView(toWav(new Float32Array([1, -1, 2])))
    expect(v.byteLength).toBe(44 + v.getUint32(40, true))
    expect(v.getUint32(24, true)).toBe(16000)
    expect(v.getInt16(44 + 6400 * 2 + 4, true)).toBe(32767)
  })
})
