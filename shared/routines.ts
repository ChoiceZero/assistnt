import { t, tr } from './i18n'
import { fold } from './text'
import { LEVELS, type Level } from './types'

export type Trigger =
  | { type: 'manual' }
  /** Days as in Date.getDay(). None means only once, the next time that hour comes. */
  | { type: 'time'; at: string; days: number[] }
  | { type: 'every'; minutes: number }
  /** When the application opens. */
  | { type: 'start' }
  | { type: 'mail'; about: string }
  /** When a window of that program appears. */
  | { type: 'app'; name: string }

/** Steps are orders, exactly as the user would say them. */
export interface RoutineDraft { name: string; steps: string[]; trigger: Trigger; enabled: boolean; /** Empty: the general one. */ level: Level | '' }
export interface Routine extends RoutineDraft { id: number; last?: { at: number; ok: boolean; text: string } }

export const DAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']
const HOURS = ['una', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'once', 'doce']
/** A spoken or written hour, over folded text and without groups. */
export const TIME = `(?:\\d{1,2}(?:[:.]\\d{2})?|${HOURS.join('|')})(?: y (?:media|cuarto)| menos cuarto| en punto)?(?: (?:de|por) la (?:manana|tarde|noche))?`

/** "las 8 y media de la tarde" to 20:30. With `now`, an hour that could be morning or evening is the next of the two. */
export function clock(text: string, now?: Date): string | null {
  const m = new RegExp(`^(\\d{1,2}|${HOURS.join('|')})(?:[:.](\\d{2}))?(?: (y media|y cuarto|menos cuarto|en punto))?(?: (?:de|por) la (manana|tarde|noche))?$`).exec(fold(text).trim())
  if (!m) return null
  let hour = HOURS.includes(m[1]) ? HOURS.indexOf(m[1]) + 1 : Number(m[1])
  const shift = { 'y media': 30, 'y cuarto': 15, 'menos cuarto': -15 }[m[3]] ?? 0
  if (hour > 23 || Number(m[2] ?? 0) > 59) return null
  if (m[4] === 'noche' && hour === 12) hour = 0
  else if ((m[4] === 'tarde' || (m[4] === 'noche' && hour > 5)) && hour < 12) hour += 12
  let total = (hour * 60 + Number(m[2] ?? 0) + shift + 1440) % 1440
  if (now && !m[4] && hour >= 1 && hour <= 12 && !m[1].startsWith('0')) {
    const passed = now.getHours() * 60 + now.getMinutes()
    const wait = (t: number) => (t - passed - 1 + 1440) % 1440
    const other = (total + 720) % 1440
    if (wait(other) < wait(total)) total = other
  }
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
}

/** "08:30 diario", "22:00 lunes y jueves", "cada 30 minutos", "al arrancar"; empty is by hand. */
export function parseWhen(text: string): Trigger {
  const said = fold(text).trim()
  if (!said) return { type: 'manual' }
  if (/^al (?:arrancar|iniciar|abrir|encender)/.test(said)) return { type: 'start' }
  const every = /^cada (\d+) ?(min|h)/.exec(said)
  if (every) return { type: 'every', minutes: Number(every[1]) * (every[2] === 'h' ? 60 : 1) }
  const m = new RegExp(`^(?:a las? )?(${TIME})(?:[ ,]+(.*))?$`).exec(said)
  const at = m && clock(m[1])
  if (!at) throw new Error(t`No entiendo cuándo. Prueba «08:30 diario», «22:00 lunes y jueves», «cada 30 minutos» o «al arrancar».`)
  const rest = m[2] ?? ''
  const days = /laborable|entre semana|lunes a viernes/.test(rest) ? [1, 2, 3, 4, 5]
    : /fin(?:es)? de semana/.test(rest) ? [0, 6]
    : /diari|dias|cada dia/.test(rest) ? [0, 1, 2, 3, 4, 5, 6] : DAYS.flatMap((d, i) => (rest.includes(fold(d)) ? [i] : []))
  return { type: 'time', at, days }
}

export function describe(when: Trigger): string {
  switch (when.type) {
    case 'manual': return t`Solo cuando lo pidas`
    case 'start': return t`Al abrir JARVIS`
    case 'every': return when.minutes % 60 ? t`Cada ${when.minutes} minutos` : when.minutes === 60 ? t`Cada hora` : t`Cada ${when.minutes / 60} horas`
    case 'mail': return when.about ? t`Al llegar un correo de o sobre «${when.about}»` : t`Al llegar un correo`
    case 'app': return t`Al abrirse ${when.name}`
    case 'time': {
      const days = [...when.days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7))
      const which = days.length === 0 ? t`Una vez` : days.length === 7 ? t`Todos los días` : days.join() === '1,2,3,4,5' ? t`De lunes a viernes` : days.map((d) => tr(DAYS[d])).join(', ')
      return t`${which[0].toUpperCase() + which.slice(1)} a las ${when.at}`
    }
  }
}

/** Whether that hour has come in the interval. */
export function due(t: Extract<Trigger, { type: 'time' }>, from: number, to: number): boolean {
  for (let m = Math.floor(from / 60_000) + 1; m * 60_000 <= to; m++) {
    const d = new Date(m * 60_000)
    // The night clocks go back some hours come twice, and a date made of its parts is the first one: only that counts.
    const first = new Date(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()).getTime() === d.getTime()
    if (first && `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` === t.at && (!t.days.length || t.days.includes(d.getDay()))) return true
  }
  return false
}

/** Checks what arrives from the interface, the disk or a model. */
export function cleanRoutine(raw: unknown): RoutineDraft {
  const r = (raw ?? {}) as Record<string, any>
  const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
  const name = str(r.name, 60)
  if (name.length < 3) throw new Error(t`El nombre necesita al menos tres letras.`)
  const steps = (Array.isArray(r.steps) ? r.steps : []).map((s) => str(s, 1000)).filter(Boolean)
  if (!steps.length) throw new Error(t`Escribe al menos un paso.`)
  // Cutting it would save something other than what was read and accepted.
  if (r.steps.some((s: unknown) => typeof s === 'string' && s.trim().length > 1000)) throw new Error(t`Un paso admite mil caracteres como mucho.`)
  if (steps.length > 20) throw new Error(t`Una rutina admite veinte pasos como mucho.`)
  const when = (r.trigger ?? {}) as Record<string, any>
  let trigger: Trigger
  switch (when.type) {
    case 'manual': case 'start': trigger = { type: when.type }; break
    case 'time':
      if (typeof when.at !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(when.at)) throw new Error(t`Falta la hora.`)
      trigger = { type: 'time', at: when.at, days: [...new Set((Array.isArray(when.days) ? when.days : []).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))] as number[] }
      break
    case 'every':
      if (!Number.isInteger(when.minutes) || when.minutes < 1 || when.minutes > 10_080) throw new Error(t`El intervalo va de un minuto a una semana.`)
      trigger = { type: 'every', minutes: when.minutes }
      break
    case 'mail': trigger = { type: 'mail', about: str(when.about, 100) }; break
    case 'app':
      if (!str(when.name, 60)) throw new Error(t`Falta el nombre del programa.`)
      trigger = { type: 'app', name: str(when.name, 60) }
      break
    default: throw new Error(t`Falta decir cuándo.`)
  }
  return { name, steps, trigger, enabled: r.enabled !== false, level: typeof r.level === 'string' && Object.hasOwn(LEVELS, r.level) ? (r.level as Level) : '' }
}
