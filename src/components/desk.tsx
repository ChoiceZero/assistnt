import { APPS } from '../../shared/host'
import { PROVIDERS } from '../../shared/providers'
import { APP_ALIASES } from '../../shared/commands'
import { mayAsk } from '../../shared/supervision'
import { LEVELS, type OpenWindow } from '../../shared/types'
import { call, host } from '../bridge'
import { cameraOff, patch, refreshAi, refreshHost, setMode } from '../jarvis'
import { openPanel } from '../panels'
import { useApp } from '../store'
import { ActionLog, AgentPermissions, attempt, Facts, useLoad } from './contents'

const FOLDERS = { escritorio: 'Escritorio', documentos: 'Documentos', descargas: 'Descargas', imagenes: 'Imágenes', musica: 'Música', videos: 'Vídeos', inicio: 'Carpeta personal' }
const capital = (t: string) => t[0].toUpperCase() + t.slice(1)

export function Desk() {
  const own = useApp((s) => s.host?.config.apps) ?? []
  // An error is the answer where there are no windows to manage.
  const [windows, reload] = useLoad(() => host.act('window_list').then((r) => JSON.parse(r) as OpenWindow[]).catch((e) => String(e)), [], 3000)
  const act = (action: string, title: string) => attempt(host.act('window', { action, title }).finally(reload))
  return (
    <div className="stack">
      <h3>Aplicaciones</h3>
      <div className="row">
        {[...APPS.filter((a) => a in APP_ALIASES), ...own].map((name) => <button key={name} onClick={() => attempt(host.act('open_app', { name }))}>{capital(name)}</button>)}
        <button className="quiet" onClick={() => openPanel('configuracion')}>Añadir otra</button>
      </div>
      <h3>Carpetas</h3>
      <div className="row">{Object.entries(FOLDERS).map(([name, label]) => <button key={name} onClick={() => attempt(host.act('open_folder', { name }))}>{label}</button>)}</div>
      <h3>Ventanas abiertas</h3>
      {typeof windows === 'string' ? <p className="empty">{windows}</p> : windows?.length === 0 && <p className="empty">No hay ninguna ventana abierta.</p>}
      <ul className="windows">
        {Array.isArray(windows) && windows.map((w) => (
          <li key={w.id}>
            <button className="grow" onClick={() => act('switch', w.id)} title={w.title}>{w.title}</button>
            <button onClick={() => act('minimize', w.id)} aria-label={`Minimizar ${w.title}`}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 18h14" /></svg></button>
            <button onClick={() => act('maximize', w.id)} aria-label={`Maximizar ${w.title}`}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5h14v14H5z" /></svg></button>
            <button onClick={() => act('close', w.id)} aria-label={`Cerrar ${w.title}`}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg></button>
          </li>
        ))}
      </ul>
    </div>
  )
}

const ASKS: Record<string, string> = {
  delete_file: 'Enviar algo a la papelera', window: 'Cerrar una ventana', forget: 'Borrar un recuerdo', delegate_to_agent: 'Encargar una tarea a un agente',
  send_message: 'Enviar un mensaje', create_routine: 'Guardar una rutina', phone_act: 'Tocar o escribir en el teléfono',
}
const SECRETS: Record<string, string> = { email: 'Contraseña del correo', elevenlabs: 'ElevenLabs' }

/** Everything that listens, watches or leaves the computer, in one place and with its switch. */
export function Security() {
  const s = useApp((s) => s)
  const [tools] = useLoad(() => call('tools:list'), [])
  const { settings } = s
  const has = (id: string) => !!s.host?.secrets.includes(id)
  const out = [
    s.ai && !s.ai.local && `Lo que dices y los recuerdos relacionados, a ${PROVIDERS[s.ai.provider].label}`,
    settings.voice.engine === 'elevenlabs' && has('elevenlabs') && 'Lo que JARVIS dice en voz alta, a ElevenLabs',
    settings.images.provider && has(settings.images.provider) && `La descripción de las imágenes que pides, a ${PROVIDERS[settings.images.provider].label}`,
    settings.email.server && has('email') && `Tu usuario y contraseña de correo, solo a ${settings.email.server}`,
    tools?.some((t) => t.name === 'web_search') && 'El texto de tus búsquedas en Internet, a los buscadores',
  ].filter((t): t is string => !!t)
  const drop = (id: string) => attempt(host.setSecret(id, '', '').then(refreshHost).then(refreshAi))
  return (
    <div className="stack">
      <h3>Ahora mismo</h3>
      <Facts rows={[
        ['Micrófono', <span className="row">{s.mic === 'on' ? 'Encendido' : 'Apagado'}{s.mic === 'on' && <button onClick={() => void patch({ voice: { micEnabled: false } })}>Apagar</button>}</span>],
        ['Cámara', <span className="row">{s.camera === 'DISABLED' ? 'Apagada' : s.camera === 'ERROR' ? 'Con error' : 'Encendida'}{s.camera === 'ACTIVE' && <button onClick={() => cameraOff()}>Apagar</button>}</span>],
      ]} />
      <button onClick={() => void setMode(settings.mode === 'privacidad' ? 'normal' : 'privacidad')}>{settings.mode === 'privacidad' ? 'Salir del modo privacidad' : 'Modo privacidad: apagar micrófono y cámara'}</button>
      <h3>Qué puede salir de tu ordenador</h3>
      {out.length ? <ul className="plain">{out.map((t) => <li key={t}>{t}</li>)}</ul> : <p className="empty">Nada. Todo se procesa aquí.</p>}
      <h3>Pido permiso antes de</h3>
      {settings.supervision.level === 'elegir'
        ? <ul className="plain">{tools?.filter((t) => mayAsk(settings.supervision, t)).map((t) => <li key={t.name}>{ASKS[t.name] ?? t.description}</li>)}</ul>
        : settings.supervision.level === 'aceptar' ? <p className="warning">Nada: está en «{LEVELS.aceptar}».</p> : <p>Todo lo que hago.</p>}
      <button onClick={() => openPanel('supervision')}>Cambiar la supervisión</button>
      <h3>Claves guardadas</h3>
      {!s.host?.secrets.length && <p className="empty">Ninguna.</p>}
      <ul className="tools">{s.host?.secrets.map((id) => <li key={id}>{SECRETS[id] ?? PROVIDERS[id as keyof typeof PROVIDERS]?.label ?? id}<button className="quiet" onClick={() => drop(id)}>Borrar</button></li>)}</ul>
      <p className="note">Se guardan cifradas en el Administrador de credenciales de Windows y cada una solo se envía a su servidor.</p>
      <h3>Agentes</h3>
      <AgentPermissions />
      <ActionLog />
    </div>
  )
}
