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

/** A long text that comes with the application, read only when somebody asks for it. */
function Text({ title, file }: { title: string; file: string }) {
  const [text, setText] = useState('')
  const load = () => fetch(file).then(async (r) => (r.ok ? setText(await r.text()) : Promise.reject(new Error(`${file}: ${r.status}`))))
  return (
    <details onToggle={(e) => e.currentTarget.open && !text && attempt(load())}>
      <summary>{title}</summary>
      <pre className="output" tabIndex={0}>{text}</pre>
    </details>
  )
}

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
      <h3>{t`Licencias`}</h3>
      <p>{t`JARVIS es software libre, con licencia ${APP.license}. Puedes usarlo, estudiarlo, cambiarlo y compartirlo con esas mismas condiciones. Se ofrece sin garantía.`}</p>
      <Text title={t`Licencia de JARVIS`} file="licencia.txt" />
      <Text title={t`Programas y bibliotecas de terceros`} file="licencias.md" />
      <p className="note">{before}<span role="img" aria-label={t`amor`}>❤️</span>{after}</p>
    </div>
  )
}
