import { useEffect, useRef, useState } from 'react'
import { language, LANGUAGES, t } from '../../shared/i18n'
import type { Settings } from '../../shared/types'
import { call } from '../bridge'
import { endSetup, patch } from '../jarvis'
import { openPanel } from '../panels'
import { useApp } from '../store'
import { attempt } from './contents'

/** What is already written: choosing another language draws everything again. */
let draft: { name: string; mic: boolean; model: boolean; check: boolean } | undefined

/** Shown the first time. Everything already has a value that works, so it can be skipped. */
export function Setup() {
  const dialog = useRef<HTMLDialogElement>(null)
  const settings = useApp((s) => s.settings)
  const ai = useApp((s) => s.ai)
  const [form, setForm] = useState(draft ?? { name: settings.userName, mic: settings.voice.micEnabled, model: true, check: true })
  const { name, mic, model, check } = form
  const change = (part: Partial<typeof form>) => setForm((draft = { ...form, ...part }))
  useEffect(() => void dialog.current?.showModal(), [])
  const missing = ai?.provider === 'ollama' && ai.online && !ai.modelReady
  const end = () => endSetup().then(() => void (draft = undefined))
  const save = async () => {
    const lang = language()
    // JARVIS starts by listening, understanding and searching in the language of the screen.
    await call('settings:patch', { userName: name.trim(), voice: { micEnabled: mic, language: lang }, search: { language: lang }, updates: { check } })
    await end()
    openPanel('ayuda')
    if (missing && model) await call('ai:pull', ai.model)
  }
  // The microphone is as the box says, also for whoever skips the rest.
  const skip = () => attempt(call('settings:patch', { voice: { micEnabled: mic } }).then(end))
  return (
    <dialog ref={dialog} className="confirm setup" onCancel={(e) => (e.preventDefault(), skip())} aria-labelledby="setup">
      <form className="stack" onSubmit={(e) => (e.preventDefault(), attempt(save()))}>
        <h2 id="setup">{t`Vamos a prepararlo`}</h2>
        <label>{t`Idioma`}
          <select value={settings.ui.language} onChange={(e) => void patch({ ui: { language: e.target.value as Settings['ui']['language'] } })}>
            <option value="auto">{t`El del ordenador`}</option>
            {Object.entries(LANGUAGES).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>
        <label>{t`Cómo quieres que te llame`}<input value={name} onChange={(e) => change({ name: e.target.value })} maxLength={60} autoComplete="off" /></label>
        <label className="check"><input type="checkbox" checked={mic} onChange={(e) => change({ mic: e.target.checked })} />{t`Usar el micrófono`}</label>
        <p className="note">{t`El ordenador puede pedirte permiso al terminar. Lo que oye se convierte en texto aquí mismo, y lo que no va dirigido a «Jarvis» se olvida.`}</p>
        {missing
          ? <label className="check"><input type="checkbox" checked={model} onChange={(e) => change({ model: e.target.checked })} />{t`Descargar ahora el modelo de IA (${ai.model}, 1,9 GB)`}</label>
          : !ai?.modelReady && <p className="note">{t`El motor de IA todavía no responde. Podrás elegirlo en el panel Inteligencia artificial.`}</p>}
        <label className="check"><input type="checkbox" checked={check} onChange={(e) => change({ check: e.target.checked })} />{t`Buscar una versión nueva una vez al día`}</label>
        <p className="note">{t`Se pregunta a GitHub, que ve la dirección IP de tu conexión. No se descarga nada solo.`}</p>
        <div>
          <button type="button" className="skip" onClick={skip}>{t`Omitir`}</button>
          <button>{t`Empezar`}</button>
        </div>
      </form>
    </dialog>
  )
}
