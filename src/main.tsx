import { createRoot } from 'react-dom/client'
import { App } from './components/App'
import { fail, boot } from './jarvis'
import './styles.css'

createRoot(document.getElementById('root')!).render(<App />)
boot().catch((e) => fail(`No he podido iniciarme: ${(e as Error).message}`))
