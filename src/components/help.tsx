import help from '../../docs/AYUDA.md?raw'
import tutorials from '../../docs/TUTORIALES.md?raw'
import { t } from '../../shared/i18n'
import { ReportBug } from './about'
import { Doc } from './doc'

export function Help() {
  return (
    <div className="stack">
      <h3>{t`Tutoriales`}</h3>
      <Doc text={tutorials} />
      <h3>{t`Preguntas`}</h3>
      <Doc text={help} />
      <h3>{t`¿No está aquí?`}</h3>
      <ReportBug />
    </div>
  )
}
