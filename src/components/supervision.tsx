import { useState } from 'react'
import { t, texts, tr } from '../../shared/i18n'
import { LEVELS, type Level } from '../../shared/types'
import { call } from '../bridge'
import { patch } from '../jarvis'
import { useApp } from '../store'
import { AgentPermissions, useLoad } from './contents'

const MEANING: Record<Level, string> = texts({
  preguntar: 'Cada función, también las inofensivas como mirar la hora.',
  elegir: 'Lo delicado, salvo lo que cambies función por función en el panel Supervisión.',
  aceptar: 'Nunca pregunto. Borro, cierro, envío mensajes y encargo tareas directamente.',
})
export const risk = () => t`Con «Aceptar todo», un correo, una página o un error de la IA pueden acabar borrando archivos o enviando mensajes sin que lo veas antes.`

export function LevelPicker() {
  const level = useApp((s) => s.settings.supervision.level)
  const [sure, setSure] = useState(false)
  const pick = (l: Level) => (l === 'aceptar' && level !== l ? setSure(true) : (setSure(false), void patch({ supervision: { level: l } })))
  return (
    <fieldset className="levels">
      <legend>{t`Permisos antes de actuar`}</legend>
      {(Object.keys(LEVELS) as Level[]).map((l) => (
        <label key={l}><input type="radio" name="level" checked={level === l} onChange={() => pick(l)} /><span><b>{LEVELS[l]}</b>{MEANING[l]}</span></label>
      ))}
      {sure && level !== 'aceptar' && (
        <div className="warning stack" role="alert">
          {risk()}
          <div className="row"><button type="button" onClick={() => setSure(false)}>{t`Dejarlo como está`}</button><button type="button" className="danger" onClick={() => (setSure(false), void patch({ supervision: { level: 'aceptar' } }))}>{t`Aceptar todo`}</button></div>
        </div>
      )}
      {level === 'aceptar' && <p className="warning">{risk()}</p>}
    </fieldset>
  )
}

export function Supervision() {
  const s = useApp((s) => s.settings.supervision)
  const [tools, , waiting] = useLoad(() => call('tools:list'), [])
  return (
    <div className="stack">
      <LevelPicker />
      {s.level === 'elegir' && <>
        <h3>{t`Función por función`}</h3>
        {waiting}
        <ul className="tools asks">
          {tools?.map((tool) => (
            <li key={tool.name}><label>{tr(tool.description)}
              <select value={s.ask[tool.name] || (tool.confirms ? 'delicado' : 'nunca')} onChange={(e) => void patch({ supervision: { ask: { [tool.name]: e.target.value } } })}>
                {tool.confirms && <option value="delicado">{t`Si es delicado`}</option>}
                <option value="siempre">{t`Siempre`}</option>
                <option value="nunca">{t`Nunca`}</option>
              </select>
            </label></li>
          ))}
        </ul>
      </>}
      <p className="note">{t`Se aplica a lo que pides hablando o escribiendo, a la IA y a las rutinas; cada rutina puede tener la suya. Los botones de los paneles actúan sin preguntar, porque los pulsas tú. Este ajuste no se puede cambiar por voz ni lo puede cambiar la IA.`}</p>
      <h3>{t`Agentes`}</h3>
      <AgentPermissions />
    </div>
  )
}
