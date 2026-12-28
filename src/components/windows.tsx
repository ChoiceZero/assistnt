import { useEffect, useRef } from 'react'
import { APPS } from '../../shared/host'
import { APP_ALIASES } from '../../shared/commands'
import { t, tr } from '../../shared/i18n'
import { host } from '../bridge'
import { refreshWindows, refused, release } from '../docking'
import { activePanel, openPanel } from '../panels'
import { get, set, useApp } from '../store'
import { attempt, useLoad } from './contents'

const capital = (s: string) => s[0].toUpperCase() + s.slice(1)

export function Launchers() {
  const own = useApp((s) => s.host?.config.apps) ?? []
  return (
    <div className="row">
      {[...APPS.filter((a) => a in APP_ALIASES), ...own].map((name) => <button key={name} onClick={() => attempt(host.act('open_app', { name }))}>{capital(tr(name))}</button>)}
      <button className="quiet" onClick={() => openPanel('programas')}>{t`Todos los programas`}</button>
      <button className="quiet" onClick={() => openPanel('configuracion')}>{t`Añadir otra`}</button>
    </div>
  )
}

/** Windows of other programs, shown in the middle of JARVIS. They are the real ones: this only keeps their place. */
export function Windows() {
  const windows = useApp((s) => s.windows)
  const shown = useApp((s) => s.shown)
  // They cover everything we draw, so they go behind whenever something of ours has to be seen.
  const front = useApp((s) => activePanel() === 'ventanas' && !s.menu && !s.confirm && !s.setup && s.infra.state === 'online')
  const place = useRef<HTMLDivElement>(null)
  useLoad(refreshWindows, [], 2000)
  useEffect(() => {
    if (!shown || !front) return
    let frame = 0
    let sent = ''
    const follow = () => {
      frame = requestAnimationFrame(follow)
      const { left, top, width, height } = place.current!.getBoundingClientRect()
      const now = [left, top, width, height].map((v) => Math.round(v * devicePixelRatio)) as [number, number, number, number]
      if (String(now) === sent) return
      sent = String(now)
      void host.dockWindow(shown, now).catch(() => refused(shown))
    }
    follow()
    return () => {
      cancelAnimationFrame(frame)
      void host.dockWindow(shown, null).catch(() => {}) // it may be closed already
    }
  }, [shown, front])
  if (!windows.length) return <div className="stack"><p className="empty">{t`Lo que abras aparece aquí, en grande.`}</p><Launchers /></div>
  return (
    <>
      <div className="tabs">
        {windows.map((w) => (
          <span key={w.id} className={w.id === shown ? 'on' : ''}>
            <button aria-pressed={w.id === shown} title={w.title} onClick={() => set({ shown: w.id })}>{w.title}</button>
            <button className="close" aria-label={t`Cerrar ${w.title}`} onClick={() => attempt(host.act('window', { action: 'close', title: w.id }).then(refreshWindows))}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg></button>
          </span>
        ))}
        <button className="quiet" onClick={() => release(get().shown)}>{t`Sacar del panel`}</button>
      </div>
      <div ref={place} className="place">{!front && <p className="empty">{t`Pulsa aquí para traerla delante.`}</p>}</div>
    </>
  )
}
