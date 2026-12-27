import { createRoot } from 'react-dom/client'
import { t } from '../shared/i18n'
import { call } from './bridge'
import { App } from './components/App'
import { Crash } from './components/crash'
import { applyLanguage, boot, fail } from './jarvis'
import { useApp } from './store'
import '@fontsource-variable/saira/wdth.css'
import './styles.css'

applyLanguage()
/** Texts are read while drawing, so another language draws everything again. */
const Root = () => <App key={useApp((s) => s.language)} />
createRoot(document.getElementById('root')!).render(<Crash><Root /></Crash>)
// The end-to-end tests ask the core through the interface's own connection: it accepts only one.
Object.assign(window, { jarvisCall: call })
boot().catch((e) => fail(t`No he podido iniciarme: ${(e as Error).message}`))
