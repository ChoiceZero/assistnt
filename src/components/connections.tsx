import { useCallback, useEffect, useState, type MouseEvent, type ReactNode } from 'react'
import { PROVIDERS } from '../../shared/providers'
import type { PhoneScreen, Settings } from '../../shared/types'
import { call, host } from '../bridge'
import { patch, picture, player, refreshHost, submit } from '../jarvis'
import { errorText, useApp } from '../store'
import { attempt, useLoad } from './contents'

function Key({ id, server, label }: { id: string; server: string; label: string }) {
  const saved = useApp((s) => !!s.host?.secrets.includes(id))
  const [key, setKey] = useState('')
  return (
    <form className="row" onSubmit={(e) => (e.preventDefault(), attempt(host.setSecret(id, server, key).then(() => setKey('')).then(refreshHost)))}>
      <label className="grow">{label}{saved && ' (guardada y cifrada)'}<input value={key} onChange={(e) => setKey(e.target.value)} type="password" autoComplete="off" /></label>
      <button disabled={!server || (!key && !saved)}>{key || !saved ? 'Guardar' : 'Borrar'}</button>
    </form>
  )
}
const State = ({ ready, children }: { ready: boolean; children: ReactNode }) => <p className={ready ? 'good' : 'note'} role="status">{children}</p>

const IMAGE_PROVIDERS = ['openai', 'gemini', 'xai'] as const
const MAIL = { 'imap.gmail.com': 'Gmail', 'imap.mail.yahoo.com': 'Yahoo', 'imap.mail.me.com': 'iCloud' }

export function Connections() {
  const { email, images, voice } = useApp((s) => s.settings)
  const secrets = useApp((s) => s.host?.secrets)
  const [tools] = useLoad(() => call('tools:list'), [secrets, email, images])
  const ready = (name: string) => !!tools?.some((t) => t.name === name)
  const [server, setServer] = useState(email.server)
  const [user, setUser] = useState(email.user)
  const hasEleven = !!secrets?.includes('elevenlabs')
  const [voices] = useLoad(async () => (hasEleven ? call('speech:voices').catch(errorText) : null), [hasEleven])
  const base = (id: keyof typeof PROVIDERS) => new URL(PROVIDERS[id].baseUrl).origin
  return (
    <div className="stack">
      <h3>Búsqueda en Internet</h3>
      <State ready={ready('web_search')}>{ready('web_search') ? 'Lista. Prueba «busca en internet» y lo que quieras saber.' : 'El buscador viene en la infraestructura de Docker y no está en marcha.'}</State>

      <h3>Correo</h3>
      <State ready={ready('read_email')}>{ready('read_email') ? 'Listo. Prueba «lee mi correo».' : 'Guarda la dirección, el servidor y la contraseña.'}</State>
      <form className="stack" onSubmit={(e) => (e.preventDefault(), void patch({ email: { server: server.trim(), user: user.trim() } }))}>
        <label>Dirección de correo<input value={user} onChange={(e) => setUser(e.target.value)} type="email" autoComplete="off" /></label>
        <div className="row">
          <label className="grow">Servidor IMAP<input value={server} onChange={(e) => setServer(e.target.value)} list="imap" placeholder="imap.gmail.com" /></label>
          <datalist id="imap">{Object.entries(MAIL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</datalist>
          <button disabled={server.trim() === email.server && user.trim() === email.user}>Guardar</button>
        </div>
      </form>
      <Key id="email" server={email.server} label="Contraseña de aplicación" />
      <p className="note">Solo leo la bandeja de entrada: no marco, envío ni borro nada. Gmail, Yahoo e iCloud piden una contraseña de aplicación, que se crea en la seguridad de tu cuenta. Outlook.com ya no admite contraseñas y no funciona.</p>
      <button disabled={!ready('read_email')} onClick={() => void submit('lee mi correo')}>Probar</button>

      <h3>Crear imágenes</h3>
      <State ready={ready('create_image')}>{ready('create_image') ? 'Listo. Prueba «crea una imagen de un faro de noche».' : 'Elige un proveedor y guarda su clave.'}</State>
      <label>Proveedor
        <select value={images.provider} onChange={(e) => void patch({ images: { provider: e.target.value as Settings['images']['provider'], model: '' } })}>
          <option value="">Ninguno</option>
          {IMAGE_PROVIDERS.map((id) => <option key={id} value={id}>{PROVIDERS[id].label}</option>)}
        </select>
      </label>
      {images.provider && <>
        <Key key={images.provider} id={images.provider} server={base(images.provider)} label={`Clave de ${PROVIDERS[images.provider].label}`} />
        <label>Modelo<input key={images.provider + images.model} defaultValue={images.model} placeholder="El recomendado" onBlur={(e) => e.target.value.trim() !== images.model && void patch({ images: { model: e.target.value.trim() } })} /></label>
        <p className="warning">La descripción sale hacia {PROVIDERS[images.provider].label} y cada imagen se cobra en tu cuenta.</p>
      </>}

      <h3>Voz de ElevenLabs (opcional)</h3>
      <p className="note">JARVIS ya habla con Piper, en tu ordenador. Con esto, lo que diga pasa por ElevenLabs y gasta los créditos de tu cuenta.</p>
      <Key id="elevenlabs" server="api.elevenlabs.io" label="Clave" />
      {typeof voices === 'string' && <p className="bad">ElevenLabs: {voices}.</p>}
      {Array.isArray(voices) && <>
        <label>Voz
          <select value={voice.elevenVoice} onChange={(e) => void patch({ voice: { elevenVoice: e.target.value } })}>
            <option value="">Elige una</option>
            {voices.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
          </select>
        </label>
        <label className="check"><input type="checkbox" checked={voice.engine === 'elevenlabs'} disabled={!voice.elevenVoice} onChange={(e) => void patch({ voice: { engine: e.target.checked ? 'elevenlabs' : 'piper' } })} />Hablar con esta voz</label>
        <button disabled={voice.engine !== 'elevenlabs'} onClick={() => attempt(player.speak('Todos los sistemas funcionan con normalidad.'))}>Probar</button>
      </>}
    </div>
  )
}

const SWIPES = { 'deslizar arriba': 'M12 19V5M6 11l6-6 6 6', 'deslizar abajo': 'M12 5v14M6 13l6 6 6-6', 'deslizar izquierda': 'M19 12H5M11 6l-6 6 6 6', 'deslizar derecha': 'M5 12h14M13 6l6 6-6 6' }

export function Phone() {
  const adb = useApp((s) => !!s.host?.phone)
  const [image, setImage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [text, setText] = useState('')
  const [app, setApp] = useState('')
  const look = useCallback(async () => {
    const { image } = JSON.parse(await host.act('phone_look')) as PhoneScreen
    setImage(picture(image))
  }, [])
  const run = useCallback((work: () => Promise<unknown>) => {
    setBusy(true)
    setError('')
    work().then(look).catch((e) => setError(errorText(e))).finally(() => setBusy(false))
  }, [look])
  const act = (action: string, target = '') => run(async () => {
    await host.act('phone_act', { action, target })
    await new Promise((r) => setTimeout(r, 400)) // the animation on the phone
  })
  useEffect(() => {
    if (adb) run(async () => {})
  }, [adb, run])
  const tap = (e: MouseEvent<HTMLImageElement>) => {
    const img = e.currentTarget
    const { offsetX, offsetY } = e.nativeEvent
    act('punto', `${Math.round((offsetX / img.clientWidth) * img.naturalWidth)} ${Math.round((offsetY / img.clientHeight) * img.naturalHeight)}`)
  }
  if (!adb) return (
    <div className="stack">
      <p>Para manejar un teléfono Android desde aquí:</p>
      <ol className="plain">
        <li>Instala en el ordenador las «platform-tools» de Android, de developer.android.com/tools/releases/platform-tools, y añade su carpeta al PATH.</li>
        <li>En el teléfono, activa la depuración USB en las opciones de desarrollador.</li>
        <li>Conéctalo por USB y acepta el permiso en su pantalla.</li>
      </ol>
      <button onClick={() => attempt(refreshHost())}>Buscar de nuevo</button>
      <p className="note">Con un iPhone no es posible.</p>
    </div>
  )
  return (
    <div className="stack">
      {error && <p className="bad" role="status">{error}</p>}
      {image && <img className="phone" src={image} onClick={tap} alt="Pantalla del teléfono. Pulsa en ella para tocar ese punto" />}
      <div className="row">
        <button disabled={busy} onClick={() => act('atras')}>Atrás</button>
        <button disabled={busy} onClick={() => act('inicio')}>Inicio</button>
        {Object.entries(SWIPES).map(([action, d]) => <button key={action} disabled={busy} onClick={() => act(action)} aria-label={action[0].toUpperCase() + action.slice(1)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg></button>)}
        <button disabled={busy} onClick={() => run(async () => {})}>{busy ? 'Espera...' : 'Actualizar'}</button>
      </div>
      <form className="row" onSubmit={(e) => (e.preventDefault(), act('abrir', app), setApp(''))}>
        <label className="grow">Abrir aplicación<input value={app} onChange={(e) => setApp(e.target.value)} placeholder="whatsapp" maxLength={100} /></label>
        <button disabled={busy || !app.trim()}>Abrir</button>
      </form>
      <form className="row" onSubmit={(e) => (e.preventDefault(), act('escribir', text), setText(''))}>
        <label className="grow">Escribir en el teléfono, sin acentos<input value={text} onChange={(e) => setText(e.target.value)} maxLength={500} /></label>
        <button disabled={busy || !text}>Escribir</button>
      </form>
    </div>
  )
}
