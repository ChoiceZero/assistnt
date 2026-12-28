import { t } from './i18n'
import { SLASH } from './slash'
import { fold } from './text'

/** Instructions the user has saved for one kind of task, as in the SKILL.md files of other assistants. */
export interface Skill { name: string; description: string; body: string; enabled: boolean }

export const LIMITS = { name: 64, description: 1024, body: 20_000 }

/** Checks one that comes from the panel, the model or a file. */
export function cleanSkill(raw: unknown): Skill {
  const { name, description, body, enabled } = (raw ?? {}) as Record<string, unknown>
  if (typeof name !== 'string' || typeof description !== 'string' || typeof body !== 'string') throw new Error(t`Dato no válido`)
  // It is typed after a «/», so «Resumen semanal» becomes «resumen-semanal».
  const id = fold(name).trim().replace(/[\s_]+/g, '-')
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id) || id.length > LIMITS.name) throw new Error(t`El nombre de la habilidad solo puede tener letras, números y guiones, y ${LIMITS.name} caracteres como mucho.`)
  if (Object.hasOwn(SLASH, id)) throw new Error(t`«${id}» ya es una orden de JARVIS. Elige otro nombre.`)
  const about = description.replace(/\s+/g, ' ').trim()
  if (!about || about.length > LIMITS.description) throw new Error(t`Falta decir cuándo usar la habilidad, en ${LIMITS.description} caracteres como mucho.`)
  if (!body.trim() || body.length > LIMITS.body) throw new Error(t`Faltan las instrucciones de la habilidad, o pasan de ${LIMITS.body} caracteres.`)
  return { name: id, description: about, body: body.trim(), enabled: enabled !== false }
}

/**
 * A SKILL.md file: a header with `name` and `description`, and the instructions.
 * shortcut: reads those two fields only, on one line or several; a YAML library if more of the header is ever needed.
 */
export function parseSkill(file: string): Skill {
  const [, head, body] = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)([\s\S]*)$/.exec(file) ?? []
  if (head === undefined) throw new Error(t`Ese archivo no es una habilidad: le falta la cabecera con «name» y «description».`)
  const field = (key: string) => {
    const text = (new RegExp(`^${key}:[ \\t]*(.*(?:\\r?\\n(?:[ \\t]+.*|(?=\\r?\\n)))*)`, 'm').exec(head)?.[1] ?? '').replace(/^[|>][+-]?[ \t]*(?=\r?\n)/, '').replace(/\s+/g, ' ').trim()
    return /^".*"$/.test(text) ? text.slice(1, -1).replace(/\\(["\\])/g, '$1') : /^'.*'$/.test(text) ? text.slice(1, -1).replace(/''/g, "'") : text
  }
  return cleanSkill({ name: field('name'), description: field('description'), body })
}
