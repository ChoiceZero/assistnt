import { t } from '../shared/i18n'
import { cleanSkill, type Skill } from '../shared/skills'
import { fold } from '../shared/text'
import type { Store } from './memory/store'

const MOST = 100

/** What the user has taught JARVIS to do in a certain way. */
export class Skills {
  constructor(private store: Store, private changed: () => void) {}

  all(): Skill[] {
    return JSON.parse(this.store.get('skills') ?? '[]') as Skill[]
  }
  find(name: string): Skill {
    const found = this.all().find((s) => s.name === fold(name).trim().replace(/[\s_]+/g, '-'))
    if (!found) throw new Error(t`No encuentro la habilidad «${name}».`)
    return found
  }
  /** With `old` it replaces that one, which may change its name. */
  save(old: string, raw: unknown): Skill {
    const skill = cleanSkill(raw)
    const rest = this.all().filter((s) => s.name !== old)
    if (rest.some((s) => s.name === skill.name)) throw new Error(t`Ya hay una habilidad con ese nombre.`)
    if (rest.length >= MOST) throw new Error(t`Ya hay cien habilidades.`)
    this.write([...rest, skill])
    return skill
  }
  remove(name: string): void {
    this.write(this.all().filter((s) => s.name !== name))
  }
  /** From a backup. Those that are already here stay as they are. Returns how many are new. */
  restore(found: Skill[]): number {
    const now = this.all()
    const fresh = found.filter((s) => !now.some((x) => x.name === s.name))
    if (now.length + fresh.length > MOST) throw new Error(t`Ya hay cien habilidades.`)
    this.write([...now, ...fresh])
    return fresh.length
  }
  private write(all: Skill[]): void {
    this.store.set('skills', JSON.stringify(all.sort((a, b) => a.name.localeCompare(b.name))))
    this.changed()
  }
}

/** The instructions for the model. They have to fit, or the engine would drop the beginning of the conversation without saying so. */
export function brief(skill: Skill, contextTokens: number): string {
  if (skill.body.length > contextTokens * 1.5) throw new Error(t`La habilidad «${skill.name}» no cabe en el contexto del modelo. Sube «Contexto» en Todos los ajustes.`)
  return `Instrucciones de la habilidad «${skill.name}», guardadas por el usuario. Síguelas:\n${skill.body}`
}

/** What there is, so that the model asks for the one it needs. shortcut: the last ones are left out if they would take over a small context; search among them if somebody has that many. */
export function menu(skills: Skill[], contextTokens: number): string {
  let room = contextTokens / 2
  const lines = skills.map((s) => `- ${s.name}: ${s.description.slice(0, 300)}`).filter((line) => (room -= line.length) > 0)
  return lines.length ? `\n\nHabilidades del usuario. Si lo que pide encaja con una, léela con use_skill antes de actuar:\n${lines.join('\n')}` : ''
}
