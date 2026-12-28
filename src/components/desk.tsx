import { useState } from 'react'
import { t, texts, tr } from '../../shared/i18n'
import { isLocal, PROVIDERS } from '../../shared/providers'
import { mayAsk } from '../../shared/supervision'
import { LEVELS, type OpenWindow } from '../../shared/types'
import { host } from '../bridge'
import { cameraOff, patch, refreshAi, refreshHost, setMode } from '../jarvis'
import { openPanel } from '../panels'
import { useApp } from '../store'
import { ActionLog, AgentPermissions, attempt, Facts, useLoad, useTools } from './contents'
import { Launchers } from './windows'

const FOLDERS = texts({ escritorio: 'Escritorio', documentos: 'Documentos', descargas: 'Descargas', imagenes: 'Imágenes', musica: 'Música', videos: 'Vídeos', inicio: 'Carpeta personal' })
const POWER = texts({ bloquear: 'Bloquear', suspender: 'Suspender', hibernar: 'Hibernar', 'cerrar sesion': 'Cerrar sesión', reiniciar: 'Reiniciar', apagar: 'Apagar' })
function Power() {
  /** The one that may lose work, until it is pressed again. */
  const [asked, setAsked] = useState('')
  const [said, setSaid] = useState('')
  const countdown = useApp((s) => s.countdown)
  const act = (action: string) => {
    setAsked('')
    attempt(host.act('power', { action }).then((text) => setSaid(action === 'cancelar' ? text : '')))
  }
  if (asked) return (
    <>
      <p className="warning">{t`Lo que no hayas guardado se puede perder.`}</p>
      <div className="row"><button onClick={() => act(asked)}>{POWER[asked as keyof typeof POWER]}</button><button className="quiet" onClick={() => setAsked('')}>{t`Cancelar`}</button></div>
    </>
  )
  return (
    <>
      <div className="row">{Object.entries(POWER).map(([id, label]) => <button key={id} onClick={() => (['cerrar sesion', 'reiniciar', 'apagar'].includes(id) ? setAsked(id) : act(id))}>{label}</button>)}</div>
      {countdown ? <div className="row"><p role="status">{countdown}</p><button className="quiet" onClick={() => act('cancelar')}>{t`Cancelar`}</button></div> : said && <p role="status">{said}</p>}
    </>
  )
}
export function Desk() {
  // An error is the answer where there are no windows to manage.
  const [windows, reload, waiting] = useLoad(() => host.act('window_list').then((r) => JSON.parse(r) as OpenWindow[]).catch((e) => String(e)), [], 3000)
  const act = (action: string, title: string) => attempt(host.act('window', { action, title }).finally(reload))
  return (
    <div className="stack">
      <h3>{t`Aplicaciones`}</h3>
      <Launchers />
      <h3>{t`Carpetas`}</h3>
      <div className="row">{Object.entries(FOLDERS).map(([name, label]) => <button key={name} onClick={() => attempt(host.act('open_folder', { name }))}>{label}</button>)}</div>
      <h3>{t`Ventanas abiertas`}</h3>
      {waiting}
      {typeof windows === 'string' ? <p className="empty">{windows}</p> : windows?.length === 0 && <p className="empty">{t`No hay ninguna ventana abierta.`}</p>}
      <ul className="windows">
        {Array.isArray(windows) && windows.map((w) => (
          <li key={w.id}>
            <button className="grow" onClick={() => act('switch', w.id)} title={w.title}>{w.title}</button>
            <button onClick={() => act('minimize', w.id)} aria-label={t`Minimizar ${w.title}`}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 18h14" /></svg></button>
            <button onClick={() => act('maximize', w.id)} aria-label={t`Maximizar ${w.title}`}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5h14v14H5z" /></svg></button>
            <button onClick={() => act('close', w.id)} aria-label={t`Cerrar ${w.title}`}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg></button>
          </li>
        ))}
      </ul>
      <h3>{t`Ordenador`}</h3>
      <Power />
    </div>
  )
}

const ASKS: Record<string, string> = texts({
  delete_file: 'Enviar algo a la papelera', window: 'Cerrar una ventana', forget: 'Borrar un recuerdo', delegate_to_agent: 'Encargar una tarea a un agente',
  send_message: 'Enviar un mensaje', create_routine: 'Guardar una rutina', phone_act: 'Tocar o escribir en el teléfono',
  pc_act: 'Pulsar o escribir en una ventana', power: 'Apagar, reiniciar o cerrar la sesión', server: 'Parar el servidor o cerrar JARVIS',
  set_option: 'Cambiar un ajuste', manage_skill: 'Guardar o borrar una habilidad', agent_plugins: 'Instalar o quitar los plugins de un agente',
})
const SECRETS: Record<string, string> = texts({ email: 'Contraseña del correo', elevenlabs: 'ElevenLabs' })

/** Everything that listens, watches or leaves the computer, in one place and with its switch. */
export function Security() {
  const s = useApp((s) => s)
  const [tools, , waiting] = useTools()
  const { settings } = s
  const has = (id: string) => !!s.host?.secrets.includes(id)
  const out = [
    s.ai && !s.ai.local && t`Lo que dices y los recuerdos relacionados, a ${PROVIDERS[s.ai.provider].label}`,
    URL.canParse(settings.ai.headroomUrl) && !isLocal(settings.ai.headroomUrl) && t`Las conversaciones con respuestas largas de las herramientas, a ${new URL(settings.ai.headroomUrl).host}, para comprimirlas`,
    settings.voice.engine === 'elevenlabs' && has('elevenlabs') && t`Lo que JARVIS dice en voz alta, a ElevenLabs`,
    settings.images.provider && has(settings.images.provider) && t`La descripción de las imágenes que pides, a ${PROVIDERS[settings.images.provider].label}`,
    settings.email.server && has('email') && t`Tu usuario y contraseña de correo, solo a ${settings.email.server}`,
    settings.updates.check && t`La dirección IP de tu conexión, a GitHub, al buscar versiones nuevas`,
    tools?.some((tool) => tool.name === 'web_search') && t`El texto de tus búsquedas en Internet, a los buscadores`,
  ].filter((line): line is string => !!line)
  const drop = (id: string) => attempt(host.setSecret(id, '', '').then(refreshHost).then(refreshAi))
  return (
    <div className="stack">
      <h3>{t`Ahora mismo`}</h3>
      <Facts rows={[
        [t`Micrófono`, <span className="row">{s.mic === 'on' ? t`Encendido` : t`Apagado`}{s.mic === 'on' && <button onClick={() => void patch({ voice: { micEnabled: false } })}>{t`Apagar`}</button>}</span>],
        [t`Cámara`, <span className="row">{s.camera === 'DISABLED' ? t`Apagada` : s.camera === 'ERROR' ? t`Con error` : t`Encendida`}{s.camera === 'ACTIVE' && <button onClick={() => cameraOff()}>{t`Apagar`}</button>}</span>],
      ]} />
      <button onClick={() => void setMode(settings.mode === 'privacidad' ? 'normal' : 'privacidad')}>{settings.mode === 'privacidad' ? t`Salir del modo privacidad` : t`Modo privacidad: apagar micrófono y cámara`}</button>
      <h3>{t`Qué puede salir de tu ordenador`}</h3>
      {out.length ? <ul className="plain">{out.map((line) => <li key={line}>{line}</li>)}</ul> : <p className="empty">{t`Nada. Todo se procesa aquí.`}</p>}
      <h3>{t`Pido permiso antes de`}</h3>
      {waiting}
      {settings.supervision.level === 'elegir'
        ? <ul className="plain">{tools?.filter((tool) => mayAsk(settings.supervision, tool)).map((tool) => <li key={tool.name}>{ASKS[tool.name] ?? tr(tool.description)}</li>)}</ul>
        : settings.supervision.level === 'aceptar' ? <p className="warning">{t`Nada: está en «${LEVELS.aceptar}».`}</p> : <p>{t`Todo lo que hago.`}</p>}
      <button onClick={() => openPanel('supervision')}>{t`Cambiar la supervisión`}</button>
      <h3>{t`Claves guardadas`}</h3>
      {!s.host?.secrets.length && <p className="empty">{t`Ninguna.`}</p>}
      <ul className="tools">{s.host?.secrets.map((id) => <li key={id}>{SECRETS[id] ?? PROVIDERS[id as keyof typeof PROVIDERS]?.label ?? id}<button className="quiet" onClick={() => drop(id)}>{t`Borrar`}</button></li>)}</ul>
      <p className="note">{t`Se guardan cifradas en el Administrador de credenciales de Windows y cada una solo se envía a su servidor.`}</p>
      <h3>{t`Agentes`}</h3>
      <AgentPermissions />
      <ActionLog />
    </div>
  )
}
