import type { Level, Settings, ToolInfo } from './types'

type Supervision = Settings['supervision']

/** What to ask before a tool runs, or undefined to go ahead. `own` is the question of a tool that is delicate by itself. */
export function questionFor(s: Supervision, level: Level, tool: string, own: string | undefined, generic: string): string | undefined {
  if (level === 'aceptar') return undefined
  if (level === 'preguntar') return own ?? generic
  const rule = s.ask[tool]
  return rule === 'nunca' ? undefined : rule === 'siempre' ? own ?? generic : own
}

/** Whether a tool may ask, for the lists on screen. */
export const mayAsk = (s: Supervision, t: Pick<ToolInfo, 'name' | 'confirms'>): boolean =>
  s.level === 'preguntar' || (s.level === 'elegir' && s.ask[t.name] !== 'nunca' && (t.confirms || s.ask[t.name] === 'siempre'))
