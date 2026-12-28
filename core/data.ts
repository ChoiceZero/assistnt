import { t } from '../shared/i18n'
import { cleanRoutine, type Routine } from '../shared/routines'
import { defaults, merge } from '../shared/settings'
import { cleanSkill, type Skill } from '../shared/skills'
import { fold } from '../shared/text'
import { CATEGORIES, type Category, type Memory, type Settings, type Thread, type Turn } from '../shared/types'

/** Goes up when an older JARVIS could not read the file. */
const VERSION = 1

export interface Backup { settings: Settings; memories: Pick<Memory, 'category' | 'text' | 'done' | 'updatedAt'>[]; routines: Routine[]; skills: Skill[]; threads: Omit<Thread, 'id' | 'kept'>[] }

/** A file bigger than this is not read back, so it is not written either. */
export const MAX = 20_000_000
/** Everything the user has put in, except the keys: those never leave the application's native side. */
export const exportData = ({ settings, memories, routines, skills, threads }: Backup): string => {
  const text = JSON.stringify({
    app: 'jarvis', formatVersion: VERSION, exportedAt: new Date().toISOString(), settings,
    memories: memories.map(({ category, text, done, updatedAt }) => ({ category, text, done, updatedAt })),
    routines: routines.map(({ name, steps, trigger, enabled, level }) => ({ name, steps, trigger, enabled, level })), skills,
    threads: threads.map(({ title, at, messages }) => ({ title, at, messages })),
  }, null, 2)
  if (text.length > MAX) throw new Error(t`Tus datos no caben en una copia. Borra alguna conversación conservada y vuelve a intentarlo.`)
  return text
}

/** Checks the whole file before anything is touched. It may come from somebody else. */
export function readBackup(text: string, now: Settings): Backup {
  let file: Record<string, unknown>
  try {
    file = JSON.parse(text)
  } catch {
    throw new Error(t`El archivo está dañado: no se puede leer.`)
  }
  if (file?.app !== 'jarvis' || !Number.isInteger(file.formatVersion)) throw new Error(t`Ese archivo no es una copia de JARVIS.`)
  if ((file.formatVersion as number) > VERSION) throw new Error(t`La copia es de una versión más nueva de JARVIS. Actualízalo primero.`)
  const list = (v: unknown): Record<string, unknown>[] => {
    if (v !== undefined && !Array.isArray(v)) throw new Error(t`El archivo está dañado: no se puede leer.`)
    return v ?? []
  }
  const memories = list(file.memories).map((m) => {
    const { category, text, done, updatedAt } = m ?? {}
    if (typeof category !== 'string' || !Object.hasOwn(CATEGORIES, category) || typeof text !== 'string' || !/[\p{L}\p{N}]/u.test(text) || text.length > 1000) throw new Error(t`El archivo está dañado: no se puede leer.`)
    return { category: category as Category, text, done: done === true, updatedAt: Number.isSafeInteger(updatedAt) ? (updatedAt as number) : Date.now() }
  })
  if (list(file.routines).length > 100) throw new Error(t`Ya hay cien rutinas.`)
  const names = new Set<string>()
  const routines = list(file.routines).flatMap((raw, i) => {
    // A file cannot give a routine leave to act without asking: that is only decided in the application.
    const r: Routine = { ...cleanRoutine(raw), level: '', id: i + 1 }
    return names.has(fold(r.name)) ? [] : (names.add(fold(r.name)), [r])
  })
  if (list(file.skills).length > 100) throw new Error(t`Ya hay cien habilidades.`)
  const skills = [...new Map(list(file.skills).map(cleanSkill).map((s) => [s.name, s])).values()]
  const damaged = (): never => { throw new Error(t`El archivo está dañado: no se puede leer.`) }
  const threads = list(file.threads).map((raw) => {
    const { title, at } = raw ?? {}
    const messages = list(raw?.messages).map((m, i): Turn => {
      const { content } = m ?? {}
      // Always the user first and then the answer: some engines refuse anything else.
      const role = i % 2 ? 'assistant' : 'user'
      return m?.role === role && typeof content === 'string' ? { role, content } : damaged()
    })
    if (typeof title !== 'string' || !title || title.length > 60 || !Number.isSafeInteger(at) || !messages.length || messages.length % 2 || messages.length > 1000) damaged()
    return { title: title as string, at: at as number, messages }
  })
  return { settings: { ...merge(defaults, file.settings), supervision: now.supervision }, memories, routines, skills, threads }
}
