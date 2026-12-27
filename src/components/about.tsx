import { useState } from 'react'
import icon from '../../assets/icon.svg'
import { APP } from '../../shared/app'
import { t, tr } from '../../shared/i18n'
import { host } from '../bridge'
import { bugReport } from '../report'
import { attempt } from './contents'

/** Opens in the system's browser: nothing from outside is ever shown inside the application. */
export const External = ({ url, children }: { url: string; children: string }) => (
  <button role="link" className="quiet" onClick={() => attempt(host.openLink(url))}>{children}</button>
)
export const ReportBug = () => <button onClick={() => attempt(bugReport().then(host.openLink))}>{t`Informar de un fallo`}</button>

export function About() {
  const [copied, setCopied] = useState(false)
  const place = t`País Vasco, España`
  // The heart is read aloud as a word, not as the name of the drawing.
  const [before, after] = t`Hecho con {corazón} en el ${place}`.split('{corazón}')
  return (
    <div className="stack">
      <div className="about">
        <img src={icon} alt="" />
        <div>
          <b>{APP.name}</b>
          <p className="note">{t`Asistente personal con voz, memoria y gestos que funciona en tu ordenador.`}</p>
        </div>
      </div>
      <div className="row">
        <span className="grow path">{t`Versión ${APP.version}`}</span>
        <button onClick={() => attempt(navigator.clipboard.writeText(APP.version).then(() => setCopied(true)))}>{copied ? t`Copiada` : t`Copiar`}</button>
      </div>
      <div className="row"><External url={APP.repo}>{t`Código fuente`}</External></div>
      <ReportBug />
      <p className="note">{t`Se abre en tu navegador un informe con la versión, el sistema y el tipo del último error. Lo revisas tú antes de enviarlo: es público.`}</p>
      <h3>{t`Desarrollo`}</h3>
      <ul className="tools">{APP.developers.map((d) => <li key={d.name}><External url={d.url}>{d.name}</External><em>{tr(d.role)}</em></li>)}</ul>
      <h3>{t`Apoyar el proyecto`}</h3>
      <div className="row">{APP.support.map((s) => <External key={s.id} url={s.url}>{s.name}</External>)}</div>
      <p className="note">{before}<span role="img" aria-label={t`amor`}>❤️</span>{after}</p>
    </div>
  )
}
