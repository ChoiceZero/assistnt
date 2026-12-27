import { createRoot } from 'react-dom/client'
import { call } from './bridge'
import { App } from './components/App'
import { fail, boot } from './jarvis'
import './styles.css'

createRoot(document.getElementById('root')!).render(<App />)
// The end-to-end tests ask the core through the interface's own connection: it accepts only one.
Object.assign(window, { jarvisCall: call })
boot().catch((e) => fail(`No he podido iniciarme: ${(e as Error).message}`))
