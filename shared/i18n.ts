import ca from './i18n/ca.json'
import en from './i18n/en.json'
import eu from './i18n/eu.json'
import gl from './i18n/gl.json'

/** The Spanish text is the key, so the code reads as what the user sees and a missing translation shows Spanish. */
const TABLES: Record<string, Record<string, string>> = { es: {}, en, eu, gl, ca }
export const LANGUAGES = { es: 'Español', en: 'English', eu: 'Euskara', gl: 'Galego', ca: 'Català' }
export type Language = keyof typeof LANGUAGES

let current: Language = 'es'
let tag = 'es-ES'
export const language = () => current
/** For dates and numbers. */
export const locale = () => tag

/** `choice` is a language or "auto", which follows the system's. Any other system language gets Spanish. */
export function setLanguage(choice: string, system: string): Language {
  const base = system.split('-')[0]
  const wanted = choice === 'auto' ? base : choice
  current = Object.hasOwn(LANGUAGES, wanted) ? (wanted as Language) : 'es'
  tag = base === current ? system : { es: 'es-ES', en: 'en-GB', eu: 'eu-ES', gl: 'gl-ES', ca: 'ca-ES' }[current]
  return current
}

/** Translates a fixed text. */
export const tr = (text: string): string => TABLES[current][text] || text
/**
 * t`Hola, ${name}` looks up "Hola, {0}". The five languages say "one" for 1 and "many" for the rest,
 * so a ternary in the code is enough; one with other rules (Polish, Arabic) would need Intl.PluralRules here.
 */
export const t = (parts: TemplateStringsArray, ...values: unknown[]): string => fill(tr(parts.reduce((key, part, i) => `${key}{${i - 1}}${part}`)), values)
export const fill = (text: string, values: unknown[]): string => text.replace(/\{(\d+)\}/g, (_, i) => String(values[Number(i)] ?? ''))

/** A table of fixed texts that is translated when read, not when the file loads. */
export const texts = <T extends Record<string, string>>(table: T): T =>
  new Proxy(table, { get: (o, k) => (typeof k === 'string' && Object.hasOwn(o, k) ? tr(o[k]) : Reflect.get(o, k)) })
