import { useState } from 'react'
import { LEVELS, type Level } from '../../shared/types'
import { call } from '../bridge'
import { patch } from '../jarvis'
import { useApp } from '../store'
import { AgentPermissions, useLoad } from './contents'

const MEANING: Record<Level, string> = {
  preguntar: 'Cada función, también las inofensivas como mirar la hora.',
  elegir: 'Lo delicado, salvo lo que cambies función por función en el panel Supervisión.',
  aceptar: 'Nunca pregunto. Borro, cierro, envío mensajes y encargo tareas directamente.',
}
export const RISK = 'Con «Aceptar todo», un correo, una página o un error de la IA pueden acabar borrando archivos o enviando mensajes sin que lo veas antes.'

export function LevelPicker() {
  const level = useApp((s) => s.settings.supervision.level)
  const [sure, setSure] = useState(false)
  const pick = (l: Level) => (l === 'aceptar' && level !== l ? setSure(true) : (setSure(false), void patch({ supervision: { level: l } })))
  return (
    <fieldset className="levels">
      <legend>Permisos antes de actuar</legend>
      {(Object.keys(LEVELS) as Level[]).map((l) => (
        <label key={l}><input type="radio" name="level" checked={level === l} onChange={() => pick(l)} /><span><b>{LEVELS[l]}</b>{MEANING[l]}</span></label>
      ))}
      {sure && level !== 'aceptar' && (
        <div className="warning stack" role="alert">
          {RISK}
          <div className="row"><button type="button" onClick={() => setSure(false)}>Dejarlo como está</button><button type="button" className="danger" onClick={() => (setSure(false), void patch({ supervision: { level: 'aceptar' } }))}>Aceptar todo</button></div>
        </div>
      )}
      {level === 'aceptar' && <p className="warning">{RISK}</p>}
    </fieldset>
  )
}

export function Supervision() {
  const s = useApp((s) => s.settings.supervision)
  const [tools] = useLoad(() => call('tools:list'), [])
  return (
    <div className="stack">
      <LevelPicker />
      {s.level === 'elegir' && <>
        <h3>Función por función</h3>
        <ul className="tools asks">
          {tools?.map((t) => (
            <li key={t.name}><label>{t.description}
              <select value={s.ask[t.name] || (t.confirms ? 'delicado' : 'nunca')} onChange={(e) => void patch({ supervision: { ask: { [t.name]: e.target.value } } })}>
                {t.confirms && <option value="delicado">Si es delicado</option>}
                <option value="siempre">Siempre</option>
                <option value="nunca">Nunca</option>
              </select>
            </label></li>
          ))}
        </ul>
      </>}
      <p className="note">Se aplica a lo que pides hablando o escribiendo, a la IA y a las rutinas; cada rutina puede tener la suya. Los botones de los paneles actúan sin preguntar, porque los pulsas tú. Este ajuste no se puede cambiar por voz ni lo puede cambiar la IA.</p>
      <h3>Agentes</h3>
      <AgentPermissions />
    </div>
  )
}
