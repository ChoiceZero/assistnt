import { at, FIELDS, kindOf, type Field, type Options } from '../shared/fields'
import { t } from '../shared/i18n'
import { defaults, merge, RANGES } from '../shared/settings'
import { fold } from '../shared/text'
import { LEVELS, type Option, type Settings, type SpeechStatus } from '../shared/types'

type Files = Pick<SpeechStatus, 'models' | 'voices'>

/** These two keep a value for each AI provider. */
const real = (settings: Settings, path: string) => (path === 'ai.model' || path === 'ai.baseUrl' ? `${path}.${settings.ai.provider}` : path)

function choices(f: Field, files: Files): Options {
  if (f.path === 'supervision.level') return Object.entries(LEVELS)
  if (Array.isArray(f.options)) return f.options
  const names = f.options === 'whisper' ? files.models : f.options === 'piper' ? files.voices : []
  return names.map((name) => [name, name])
}

/** The settings as the command line shows them. Labels go in Spanish: whoever prints them translates. */
export const listOptions = (settings: Settings, files: Files): Option[] =>
  Object.entries(FIELDS).flatMap(([group, fields]) => fields.map((f) => ({
    group, path: f.path, label: f.label, value: String(at(settings, real(settings, f.path)) ?? ''),
    choices: kindOf(f) === 'toggle' ? [['true', ''], ['false', '']] : choices(f, files), range: RANGES[f.path] ?? null,
  })))

/** The settings with one changed by hand, or back to its original value with null. What is not valid is an error, never ignored. */
export function setOption(settings: Settings, files: Files, path: string, raw: string | null): Settings {
  const f = Object.values(FIELDS).flat().find((f) => f.path === path)
  if (!f) throw new Error(t`No existe la opción «${path}».`)
  const original = at(defaults, path)
  let value: unknown = raw ?? (typeof original === 'object' ? '' : original)
  if (raw !== null) {
    if (f.options === 'mics' || f.options === 'cameras') throw new Error(t`Los micrófonos y las cámaras se eligen en la ventana de JARVIS.`)
    const allowed = choices(f, files).map(([id]) => id)
    if (typeof original === 'boolean') value = ['si', 'yes', 'on', 'true', '1', 'bai'].includes(fold(raw)) || (['no', 'off', 'false', '0', 'ez'].includes(fold(raw)) ? false : raw)
    else if (typeof original === 'number') value = raw.trim() ? Number(raw.replace(',', '.')) : NaN
    if (allowed.length && !allowed.includes(raw)) value = undefined
  }
  const next = merge(settings, real(settings, path).split('.').reduceRight<unknown>((v, k) => ({ [k]: v }), value))
  if (value === undefined || at(next, real(settings, path)) !== value) throw new Error(t`«${raw ?? ''}» no es un valor válido para ${path}.`)
  return next
}
