import { Component, type ReactNode } from 'react'
import { t } from '../../shared/i18n'
import { report } from '../jarvis'
import { ReportBug } from './about'

/** The last resort. A panel that fails has its own message; this is for when nothing else can be drawn. */
export class Crash extends Component<{ children: ReactNode }, { error?: Error }> {
  state: { error?: Error } = {}
  static getDerivedStateFromError = (error: Error) => ({ error })
  componentDidCatch(error: Error) {
    report('Pantalla', error)
  }
  render() {
    const { error } = this.state
    if (!error) return this.props.children
    const detail = String(error.stack ?? error)
    return (
      <main className="app crash" role="alert">
        <div className="stack">
          <h1>{t`JARVIS se ha parado`}</h1>
          <p>{t`Ha fallado la pantalla. Tus recuerdos, rutinas y ajustes siguen guardados.`}</p>
          <div className="row"><button onClick={() => location.reload()} autoFocus>{t`Volver a empezar`}</button><ReportBug /></div>
          <details>
            <summary>{t`Detalles`}</summary>
            <pre className="output">{detail}</pre>
            <button onClick={() => void navigator.clipboard.writeText(detail)}>{t`Copiar`}</button>
          </details>
        </div>
      </main>
    )
  }
}
