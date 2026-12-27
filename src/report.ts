import { APP } from '../shared/app'
import { t } from '../shared/i18n'
import type { SystemInfo } from '../shared/types'
import { host } from './bridge'

/** Kind and place of the last error. Never its message: it can carry names, paths or what the user said. */
let last = ''
export function remember(e: unknown): void {
  const { name, stack } = (e ?? {}) as Error
  const place = /([\w.-]+\.[jt]sx?):\d+:\d+/.exec(stack ?? '')?.[0]
  last = `${name ?? typeof e}${place ? ` (${place})` : ''}`
}

/** Address of a report on GitHub, filled in but not sent. */
export async function bugReport(): Promise<string> {
  const os = await host.act('system_info').then((r) => (JSON.parse(r) as SystemInfo).os, () => navigator.platform)
  const body = [`**${t`Qué ha pasado`}**`, '', '', `**${t`Qué esperabas`}**`, '', '', `**${t`Cómo repetirlo`}**`, '1. ', '', '---', `JARVIS ${APP.version}`, os, last].join('\n').trim()
  return `${APP.repo}/issues/new?${new URLSearchParams({ labels: 'bug', body })}`
}
