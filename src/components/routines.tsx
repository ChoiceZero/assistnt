import { useState } from 'react'
import { locale, t, texts, tr } from '../../shared/i18n'
import { DAYS, describe, type Routine, type RoutineDraft, type Trigger } from '../../shared/routines'
import { LEVELS, type Level, type OpenWindow } from '../../shared/types'
import { call, host } from '../bridge'
import { patch, stopTalking } from '../jarvis'
import { openPanel } from '../panels'
import { useApp } from '../store'
import { attempt, useLoad } from './contents'
import { Autostart } from './Settings'
import { risk } from './supervision'

const WHEN: Record<Trigger['type'], string> = texts({
  manual: 'Solo cuando lo pida', time: 'A una hora', every: 'Cada cierto tiempo', start: 'Al abrir JARVIS', mail: 'Al llegar un correo', app: 'Al abrirse un programa',
})
const FIRST: { [K in Trigger['type']]: Trigger } = {
  manual: { type: 'manual' }, time: { type: 'time', at: '08:00', days: [1, 2, 3, 4, 5] }, every: { type: 'every', minutes: 60 }, start: { type: 'start' },
  mail: { type: 'mail', about: '' }, app: { type: 'app', name: '' },
}
const EMPTY: RoutineDraft = { name: '', steps: [], trigger: FIRST.manual, enabled: true, level: '' }

function Editor({ id, routine, done }: { id: number; routine: RoutineDraft; done: () => void }) {
  const [r, setR] = useState(routine)
  const [steps, setSteps] = useState(routine.steps.join('\n'))
  const mailReady = useApp((s) => !!s.settings.email.server && !!s.host?.secrets.includes('email'))
  const [windows] = useLoad(async () => (r.trigger.type === 'app' ? (JSON.parse(await host.act('window_list')) as OpenWindow[]) : null), [r.trigger.type])
  const on = r.trigger
  const when = (trigger: Trigger) => setR({ ...r, trigger })
  return (
    <form className="stack" onSubmit={(e) => (e.preventDefault(), attempt(call('routines:save', id, { ...r, steps: steps.split('\n') }).then(done)))}>
      <label>{t`Nombre`}<input value={r.name} onChange={(e) => setR({ ...r, name: e.target.value })} placeholder={t`Buenos días`} minLength={3} maxLength={60} required /></label>
      <label>{t`Pasos, uno por línea`}
        <textarea rows={5} value={steps} onChange={(e) => setSteps(e.target.value)} placeholder={t`di Buenos días, señor\nqué hora es\nlee mi correo\nabre el navegador`} required />
      </label>
      <p className="note">{t`Cada paso es una orden como las que dices en voz alta. Además, «di...» lee un texto y «espera 10 segundos» hace una pausa.`}</p>
      <label>{t`Cuándo`}<select value={on.type} onChange={(e) => when(FIRST[e.target.value as Trigger['type']])}>{Object.entries(WHEN).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      {on.type === 'time' && <>
        <label>{t`Hora`}<input type="time" value={on.at} onChange={(e) => when({ ...on, at: e.target.value })} required /></label>
        <div className="row days" role="group" aria-label={t`Días`}>
          {[1, 2, 3, 4, 5, 6, 0].map((d) => <button type="button" key={d} aria-pressed={on.days.includes(d)} aria-label={tr(DAYS[d])} onClick={() => when({ ...on, days: on.days.includes(d) ? on.days.filter((x) => x !== d) : [...on.days, d] })}>{tr(DAYS[d]).slice(0, 2)}</button>)}
        </div>
        {!on.days.length && <p className="note">{t`Sin días, se ejecuta una sola vez y se pausa.`}</p>}
      </>}
      {on.type === 'every' && <label>{t`Minutos`}<input type="number" min={1} max={10080} value={on.minutes || ''} onChange={(e) => when({ ...on, minutes: Number(e.target.value) })} required /></label>}
      {on.type === 'mail' && <>
        <label>{t`De o sobre (vacío: cualquiera)`}<input value={on.about} onChange={(e) => when({ ...on, about: e.target.value })} maxLength={100} /></label>
        <p className={mailReady ? 'note' : 'warning'}>{mailReady ? t`Miro el correo cada cinco minutos.` : t`Primero configura el correo en Conexiones.`}</p>
      </>}
      {on.type === 'app' && <>
        <label>{t`Programa`}<input value={on.name} onChange={(e) => when({ ...on, name: e.target.value })} list="open-apps" placeholder="spotify" maxLength={60} required /></label>
        <datalist id="open-apps">{[...new Set(windows?.map((w) => w.app))].map((a) => <option key={a} value={a} />)}</datalist>
      </>}
      <label>{t`Supervisión`}
        <select value={r.level} onChange={(e) => setR({ ...r, level: e.target.value as Level | '' })}>
          <option value="">{t`La general`}</option>
          {Object.entries(LEVELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </label>
      {r.level === 'aceptar' ? <p className="warning">{risk()}</p> : on.type !== 'manual' && <p className="note">{t`Si un paso pide permiso y no contestas, ese paso no se hace.`}</p>}
      <div className="row"><button>{t`Guardar`}</button><button type="button" className="quiet" onClick={done}>{t`Cancelar`}</button></div>
    </form>
  )
}

function Row({ r, edit }: { r: Routine & { running: boolean }; edit: () => void }) {
  const [sure, setSure] = useState(false)
  return (
    <li>
      <label className="check"><input type="checkbox" checked={r.enabled} onChange={(e) => attempt(call('routines:save', r.id, { ...r, enabled: e.target.checked }))} aria-label={t`Activa: ${r.name}`} /><b>{r.name}</b></label>
      <p>{describe(r.trigger)}{r.level && `. ${LEVELS[r.level]}`}</p>
      {r.running ? <p className="good" role="status">{t`En marcha`}</p> : r.last && <p className={r.last.ok ? 'note' : 'bad'}>{new Date(r.last.at).toLocaleString(locale(), { dateStyle: 'short', timeStyle: 'short' })}: {r.last.text || t`Hecho.`}</p>}
      <div className="row">
        {sure ? <><span className="grow">{t`¿Borrar esta rutina?`}</span><button onClick={() => setSure(false)}>{t`No`}</button><button className="danger" onClick={() => attempt(call('routines:remove', r.id))}>{t`Borrar`}</button></> : <>
          {r.running ? <button onClick={stopTalking}>{t`Detener`}</button> : <button onClick={() => attempt(call('routines:run', r.id))}>{t`Ejecutar`}</button>}
          <button onClick={edit}>{t`Editar`}</button>
          <button className="quiet" onClick={() => setSure(true)}>{t`Borrar`}</button>
        </>}
      </div>
    </li>
  )
}

export function RoutinesPanel() {
  const version = useApp((s) => s.routinesVersion)
  const enabled = useApp((s) => s.settings.routines.enabled)
  const [list, , waiting] = useLoad(() => call('routines:list'), [version])
  const [editing, setEditing] = useState<number | null>(null)
  if (editing !== null) return <Editor id={editing} routine={list?.find((r) => r.id === editing) ?? EMPTY} done={() => setEditing(null)} />
  return (
    <div className="stack">
      <button onClick={() => setEditing(0)}>{t`Nueva rutina`}</button>
      {!enabled && <p className="warning">{t`Las automatizaciones están en pausa. Las rutinas solo se ejecutan si las pides.`}</p>}
      {waiting}
      {list?.length === 0 && <p className="empty">{t`Todavía no hay ninguna. También puedes decir «todos los días a las 8 lee mi correo» o «recuérdame llamar a Ana a las 5».`}</p>}
      <ul className="routines">{list?.map((r) => <Row key={r.id} r={r} edit={() => setEditing(r.id)} />)}</ul>
      <label className="check"><input type="checkbox" checked={enabled} onChange={(e) => void patch({ routines: { enabled: e.target.checked } })} />{t`Automatizaciones en marcha`}</label>
      <Autostart />
      <p className="note">{t`Las rutinas solo se ejecutan con JARVIS abierto. Las horas que pasen con él cerrado no se recuperan.`}</p>
      <button className="quiet" onClick={() => openPanel('supervision')}>{t`Permisos y supervisión`}</button>
    </div>
  )
}
