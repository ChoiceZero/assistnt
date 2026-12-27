import { APP } from '../shared/app'
import { t } from '../shared/i18n'
import type { Release, Updates } from '../shared/types'
import { compare } from '../shared/version'
import type { Store } from './memory/store'

const DAY = 24 * 3600_000
export const RELEASES = `${APP.repo.replace('github.com', 'api.github.com/repos')}/releases?per_page=30`

/** The published versions. "stored" asks nobody, "daily" at most once a day, "now" always. Nothing is downloaded or run. */
export async function updates(store: Store, when: 'stored' | 'daily' | 'now', url = RELEASES, current: string = APP.version): Promise<Updates> {
  let stored: { at: number; releases: Release[] } = { at: 0, releases: [] }
  try {
    stored = JSON.parse(store.get('releases') ?? 'null') ?? stored
  } catch { /* asked again */ }
  if (when === 'now' || (when === 'daily' && Date.now() - stored.at > DAY)) {
    const res = await fetch(url, { headers: { accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(15_000) })
      .catch(() => Promise.reject(new Error(t`No he podido conectar con GitHub.`)))
    if (res.status === 404) throw new Error(t`GitHub no encuentra las versiones: el proyecto todavía no es público.`)
    if (!res.ok) throw new Error(t`GitHub ha respondido con un error (${res.status}). Prueba más tarde.`)
    const list = (await res.json()) as { tag_name: string; published_at: string; body: string | null; prerelease: boolean }[]
    const releases = list.filter((r) => /^v?\d+\.\d+\.\d+(-[\w.]+)?$/.test(r.tag_name) && (!r.prerelease || r.tag_name.includes('-')))
      .map((r) => ({ version: r.tag_name, date: r.published_at, notes: (r.body ?? '').slice(0, 20_000) }))
      .sort((a, b) => compare(b.version, a.version))
    stored = { at: Date.now(), releases }
    store.set('releases', JSON.stringify(stored))
  }
  // Those who use a normal version are not told about the trial ones. Not when storing: the next version may be of the other kind.
  const releases = stored.releases.filter((r) => !r.version.includes('-') || current.includes('-'))
  const [last] = releases
  return { ...stored, releases, newer: last && compare(last.version, current) > 0 ? last.version : '' }
}
