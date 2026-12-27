import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Assistant } from '../core/ai/assistant'
import { Store } from '../core/memory/store'
import { Routines } from '../core/routines'
import { clock, cleanRoutine, describe as text, due, parseWhen, type Trigger } from '../shared/routines'
import { defaults } from '../shared/settings'

const MINUTE = 60_000
const at = (h: number, m = 0, day = 1) => new Date(2026, 5, day, h, m).getTime() // the 1st is a Monday

describe('horas', () => {
  it.each([['8', '08:00'], ['8:05', '08:05'], ['ocho y media de la tarde', '20:30'], ['las 9'.slice(4), '09:00'], ['1 menos cuarto', '00:45'], ['12 de la noche', '00:00'], ['12 de la mañana', '12:00'], ['25', null], ['8:70', null], ['luego', null]])('%s', (t, r) => expect(clock(t)).toBe(r))
  it('sin decir mañana o tarde, es la siguiente', () => {
    expect(clock('5', new Date(at(13)))).toBe('17:00')
    expect(clock('5', new Date(at(18)))).toBe('05:00')
    expect(clock('17:30', new Date(at(18)))).toBe('17:30')
    expect(clock('5 de la mañana', new Date(at(13)))).toBe('05:00')
  })
  it.each([
    ['08:30 diario', 'Todos los días a las 08:30'], ['22:00 lunes y jueves', 'Lunes, jueves a las 22:00'], ['7 de lunes a viernes', 'De lunes a viernes a las 07:00'], ['17:00', 'Una vez a las 17:00'],
    ['cada 90 minutos', 'Cada 90 minutos'], ['cada 2 horas', 'Cada 2 horas'], ['al arrancar', 'Al abrir JARVIS'], ['08:30 días laborables', 'De lunes a viernes a las 08:30'], ['9 los días de fin de semana', 'Sábado, domingo a las 09:00'], ['', 'Solo cuando lo pidas'],
  ])('«%s»', (t, r) => expect(text(parseWhen(t))).toBe(r))
  it('rechaza lo que no entiende', () => {
    expect(() => parseWhen('cuando llueva')).toThrow('No entiendo')
    for (const trigger of [{ type: 'time', at: '24:00' }, { type: 'time', at: ['08:00'] }, { type: 'every', minutes: 0 }, { type: 'app' }, { type: 'x' }, null]) expect(() => cleanRoutine({ name: 'abc', steps: ['x'], trigger })).toThrow()
  })
  it('no recorta un paso ni acepta un permiso que no es texto', () => {
    const r = { name: 'abc', steps: ['x'], trigger: { type: 'manual' } }
    expect(() => cleanRoutine({ ...r, steps: ['x'.repeat(1001)] })).toThrow('mil caracteres')
    expect(cleanRoutine({ ...r, level: ['aceptar'] }).level).toBe('')
  })
  it('vence una vez, en su día', () => {
    const t = { type: 'time', at: '08:30', days: [1] } as const
    const trigger = { ...t, days: [...t.days] }
    expect(due(trigger, at(8, 29), at(8, 30))).toBe(true)
    expect(due(trigger, at(8, 30), at(8, 31))).toBe(false)
    expect(due(trigger, at(8, 29, 2), at(8, 30, 2))).toBe(false)
  })
  it('vence una sola vez la noche en que se atrasa el reloj', () => {
    const before = process.env.TZ
    process.env.TZ = 'Europe/Madrid'
    try {
      const utc = (h: number, m: number) => Date.UTC(2026, 9, 25, h, m)
      const night = { type: 'time' as const, at: '02:30', days: [] }
      expect(due(night, utc(0, 29), utc(0, 30))).toBe(true)
      expect(due(night, utc(1, 29), utc(1, 30))).toBe(false)
      expect(due({ ...night, at: '03:30' }, utc(2, 29), utc(2, 30))).toBe(true)
      // There it is only half an hour.
      process.env.TZ = 'Australia/Lord_Howe'
      const at = (h: number, m: number) => Date.UTC(2026, 3, 4, h, m)
      expect(due({ ...night, at: '01:45' }, at(14, 44), at(14, 45))).toBe(true)
      expect(due({ ...night, at: '01:45' }, at(15, 14), at(15, 15))).toBe(false)
    } finally {
      if (before === undefined) delete process.env.TZ
      else process.env.TZ = before
    }
  })
})

describe('automatizaciones', () => {
  afterEach(() => vi.useRealTimers())
  function rig(trigger: Trigger) {
    vi.useFakeTimers({ now: at(8) })
    const store = new Store(':memory:')
    const ran: string[] = []
    const world = { connected: true, apps: ['explorer'], mail: 5, enabled: true }
    const assistant = { handle: async (t: string) => (ran.push(t), { text: 'Hecho.' }), cancel: () => {}, clear: () => {} } as unknown as Assistant
    const make = () => new Routines({
      store, assistant, settings: () => ({ ...defaults, routines: { ...defaults.routines, enabled: world.enabled } }), apps: () => [], connected: () => world.connected, emit: () => {},
      newestMail: async () => world.mail, openApps: async () => world.apps, log: () => {},
    })
    const routines = make()
    routines.save(0, { name: 'Prueba', steps: ['paso'], trigger })
    /** Lets time pass, with a look every ten seconds. */
    const pass = async (minutes: number) => {
      for (let i = 0; i < minutes * 6; i++) {
        vi.setSystemTime(Date.now() + 10_000)
        await routines.tick()
      }
      await vi.advanceTimersByTimeAsync(0)
      return ran.splice(0).length
    }
    return { routines, pass, world, make, store, ran, assistant }
  }
  it('a una hora, cada día', async () => {
    const r = rig({ type: 'time', at: '08:05', days: [0, 1, 2, 3, 4, 5, 6] })
    expect(await r.pass(4)).toBe(0)
    expect(await r.pass(2)).toBe(1)
    expect(await r.pass(24 * 60)).toBe(1)
  })
  it('una sola vez, y sobrevive a un reinicio', async () => {
    const r = rig({ type: 'time', at: '08:05', days: [] })
    expect(await r.pass(24 * 60 + 10)).toBe(1)
    expect(r.make().all()[0]).toMatchObject({ enabled: false, last: { ok: true, text: 'Hecho.' } })
  })
  it('no recupera lo que pasó con la aplicación cerrada o el ordenador dormido', async () => {
    const r = rig({ type: 'time', at: '08:05', days: [1] })
    r.world.connected = false
    expect(await r.pass(10)).toBe(0)
    r.world.connected = true
    expect(await r.pass(10)).toBe(0)
    const s = rig({ type: 'time', at: '08:05', days: [1] })
    vi.setSystemTime(at(8) + 60 * MINUTE)
    expect(await s.pass(1)).toBe(0)
  })
  it('cada cierto tiempo, también tras una pausa', async () => {
    const r = rig({ type: 'every', minutes: 10 })
    expect(await r.pass(35)).toBe(3)
    r.world.enabled = false
    expect(await r.pass(30)).toBe(0)
    r.world.enabled = true
    expect(await r.pass(9)).toBe(0)
    expect(await r.pass(2)).toBe(1)
  })
  it('al abrirse un programa, no mientras sigue abierto', async () => {
    const r = rig({ type: 'app', name: 'spotify' })
    expect(await r.pass(1)).toBe(0)
    r.world.apps = ['explorer', 'Spotify']
    expect(await r.pass(5)).toBe(1)
    r.world.apps = ['explorer']
    await r.pass(1)
    r.world.apps = ['Spotify']
    expect(await r.pass(1)).toBe(1)
  })
  it('«para» también detiene lo que estaba a punto de empezar', async () => {
    const r = rig({ type: 'manual' })
    r.routines.run(1)
    r.routines.cancel()
    expect(await r.pass(1)).toBe(0)
  })
  it('una rutina borrada mientras espera no ejecuta la que se crea después', async () => {
    const r = rig({ type: 'every', minutes: 1 })
    let finish = () => {}
    r.assistant.handle = (t) => new Promise((ok) => (r.ran.push(t), (finish = () => ok({ text: 'Hecho.' }))))
    r.routines.save(0, { name: 'Otra', steps: ['otra'], trigger: { type: 'every', minutes: 1 } })
    expect(await r.pass(2)).toBe(1) // the first one is still going, the other waits
    r.routines.remove(2)
    expect(r.routines.save(0, { name: 'Nueva', steps: ['nueva'], trigger: { type: 'manual' } }).id).toBe(3)
    finish()
    expect(await r.pass(0)).toBe(0)
  })
  it('desactivar una que espera la quita de la cola', async () => {
    const r = rig({ type: 'every', minutes: 1 })
    let finish = () => {}
    r.assistant.handle = (t) => new Promise((ok) => (r.ran.push(t), (finish = () => ok({ text: 'Hecho.' }))))
    const other = { name: 'Otra', steps: ['otra'], trigger: { type: 'every', minutes: 1 } }
    r.routines.save(0, other)
    expect(await r.pass(2)).toBe(1)
    r.routines.save(2, { ...other, enabled: false })
    finish()
    expect(await r.pass(0)).toBe(0)
  })
  it('al desactivarlas, las que esperaban no arrancan', async () => {
    const r = rig({ type: 'every', minutes: 1 })
    let finish = () => {}
    r.assistant.handle = (t) => new Promise((ok) => (r.ran.push(t), (finish = () => ok({ text: 'Hecho.' }))))
    r.routines.save(0, { name: 'Otra', steps: ['otra'], trigger: { type: 'every', minutes: 1 } })
    expect(await r.pass(2)).toBe(1)
    r.world.enabled = false
    finish()
    expect(await r.pass(1)).toBe(0)
  })
  it('un fallo al guardar no impide las siguientes', async () => {
    const r = rig({ type: 'every', minutes: 1 })
    const broken = vi.spyOn(r.store, 'set').mockImplementation(() => { throw new Error('disco lleno') })
    expect(await r.pass(2)).toBe(1)
    broken.mockRestore()
    expect(await r.pass(1)).toBe(1)
  })
  it('al llegar un correo', async () => {
    const r = rig({ type: 'mail', about: '' })
    expect(await r.pass(12)).toBe(0)
    r.world.mail = 6
    expect(await r.pass(12)).toBe(1)
  })
})
