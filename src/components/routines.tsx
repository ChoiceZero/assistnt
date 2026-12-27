import { useState } from 'react'
import { DAYS, describe, type Routine, type RoutineDraft, type Trigger } from '../../shared/routines'
import { LEVELS, type Level, type OpenWindow } from '../../shared/types'
import { call, host } from '../bridge'
import { patch, stopTalking } from '../jarvis'
import { openPanel } from '../panels'
import { useApp } from '../store'
import { attempt, useLoad } from './contents'
import { Autostart } from './Settings'
import { RISK } from './supervision'

const WHEN: Record<Trigger['type'], string> = {
  manual: 'Solo cuando lo pida', time: 'A una hora', every: 'Cada cierto tiempo', start: 'Al abrir JARVIS', mail: 'Al llegar un correo', app: 'Al abrirse un programa',
}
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
  const t = r.trigger
  const when = (trigger: Trigger) => setR({ ...r, trigger })
  return (
    <form className="stack" onSubmit={(e) => (e.preventDefault(), attempt(call('routines:save', id, { ...r, steps: steps.split('\n') }).then(done)))}>
      <label>Nombre<input value={r.name} onChange={(e) => setR({ ...r, name: e.target.value })} placeholder="Buenos días" minLength={3} maxLength={60} required /></label>
      <label>Pasos, uno por línea
        <textarea rows={5} value={steps} onChange={(e) => setSteps(e.target.value)} placeholder={'di Buenos días, señor\nqué hora es\nlee mi correo\nabre el navegador'} required />
      </label>
      <p className="note">Cada paso es una orden como las que dices en voz alta. Además, «di...» lee un texto y «espera 10 segundos» hace una pausa.</p>
      <label>Cuándo<select value={t.type} onChange={(e) => when(FIRST[e.target.value as Trigger['type']])}>{Object.entries(WHEN).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      {t.type === 'time' && <>
        <label>Hora<input type="time" value={t.at} onChange={(e) => when({ ...t, at: e.target.value })} required /></label>
        <div className="row days" role="group" aria-label="Días">
          {[1, 2, 3, 4, 5, 6, 0].map((d) => <button type="button" key={d} aria-pressed={t.days.includes(d)} aria-label={DAYS[d]} onClick={() => when({ ...t, days: t.days.includes(d) ? t.days.filter((x) => x !== d) : [...t.days, d] })}>{DAYS[d].slice(0, 2)}</button>)}
        </div>
        {!t.days.length && <p className="note">Sin días, se ejecuta una sola vez y se pausa.</p>}
      </>}
      {t.type === 'every' && <label>Minutos<input type="number" min={1} max={10080} value={t.minutes || ''} onChange={(e) => when({ ...t, minutes: Number(e.target.value) })} required /></label>}
      {t.type === 'mail' && <>
        <label>De o sobre (vacío: cualquiera)<input value={t.about} onChange={(e) => when({ ...t, about: e.target.value })} maxLength={100} /></label>
        <p className={mailReady ? 'note' : 'warning'}>{mailReady ? 'Miro el correo cada cinco minutos.' : 'Primero configura el correo en Conexiones.'}</p>
      </>}
      {t.type === 'app' && <>
        <label>Programa<input value={t.name} onChange={(e) => when({ ...t, name: e.target.value })} list="open-apps" placeholder="spotify" maxLength={60} required /></label>
        <datalist id="open-apps">{[...new Set(windows?.map((w) => w.app))].map((a) => <option key={a} value={a} />)}</datalist>
      </>}
      <label>Supervisión
        <select value={r.level} onChange={(e) => setR({ ...r, level: e.target.value as Level | '' })}>
          <option value="">La general</option>
          {Object.entries(LEVELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </label>
      {r.level === 'aceptar' ? <p className="warning">{RISK}</p> : t.type !== 'manual' && <p className="note">Si un paso pide permiso y no contestas, ese paso no se hace.</p>}
      <div className="row"><button>Guardar</button><button type="button" className="quiet" onClick={done}>Cancelar</button></div>
    </form>
  )
}

function Row({ r, edit }: { r: Routine & { running: boolean }; edit: () => void }) {
  const [sure, setSure] = useState(false)
  return (
    <li>
      <label className="check"><input type="checkbox" checked={r.enabled} onChange={(e) => attempt(call('routines:save', r.id, { ...r, enabled: e.target.checked }))} aria-label={`Activa: ${r.name}`} /><b>{r.name}</b></label>
      <p>{describe(r.trigger)}{r.level && `. ${LEVELS[r.level]}`}</p>
      {r.running ? <p className="good" role="status">En marcha</p> : r.last && <p className={r.last.ok ? 'note' : 'bad'}>{new Date(r.last.at).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' })}: {r.last.text || 'Hecho.'}</p>}
      <div className="row">
        {sure ? <><span className="grow">¿Borrar esta rutina?</span><button onClick={() => setSure(false)}>No</button><button className="danger" onClick={() => attempt(call('routines:remove', r.id))}>Borrar</button></> : <>
          {r.running ? <button onClick={stopTalking}>Detener</button> : <button onClick={() => attempt(call('routines:run', r.id))}>Ejecutar</button>}
          <button onClick={edit}>Editar</button>
          <button className="quiet" onClick={() => setSure(true)}>Borrar</button>
        </>}
      </div>
    </li>
  )
}

export function RoutinesPanel() {
  const version = useApp((s) => s.routinesVersion)
  const enabled = useApp((s) => s.settings.routines.enabled)
  const [list] = useLoad(() => call('routines:list'), [version])
  const [editing, setEditing] = useState<number | null>(null)
  if (editing !== null) return <Editor id={editing} routine={list?.find((r) => r.id === editing) ?? EMPTY} done={() => setEditing(null)} />
  return (
    <div className="stack">
      <button onClick={() => setEditing(0)}>Nueva rutina</button>
      {!enabled && <p className="warning">Las automatizaciones están en pausa. Las rutinas solo se ejecutan si las pides.</p>}
      {list?.length === 0 && <p className="empty">Todavía no hay ninguna. También puedes decir «todos los días a las 8 lee mi correo» o «recuérdame llamar a Ana a las 5».</p>}
      <ul className="routines">{list?.map((r) => <Row key={r.id} r={r} edit={() => setEditing(r.id)} />)}</ul>
      <label className="check"><input type="checkbox" checked={enabled} onChange={(e) => void patch({ routines: { enabled: e.target.checked } })} />Automatizaciones en marcha</label>
      <Autostart />
      <p className="note">Las rutinas solo se ejecutan con JARVIS abierto. Las horas que pasen con él cerrado no se recuperan.</p>
      <button className="quiet" onClick={() => openPanel('supervision')}>Permisos y supervisión</button>
    </div>
  )
}
