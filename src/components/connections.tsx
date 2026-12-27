import { useCallback, useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { t, texts } from '../../shared/i18n'
import { PROVIDERS } from '../../shared/providers'
import type { PhoneScreen, Settings } from '../../shared/types'
import { call, host } from '../bridge'
import { patch, picture, player, refreshHost, submit } from '../jarvis'
import { errorText, useApp } from '../store'
import { attempt, useLoad, useTools } from './contents'

function Key({ id, server, label }: { id: string; server: string; label: string }) {
  const saved = useApp((s) => !!s.host?.secrets.includes(id))
  const [key, setKey] = useState('')
  return (
    <form className="row" onSubmit={(e) => (e.preventDefault(), attempt(host.setSecret(id, server, key).then(() => setKey('')).then(refreshHost)))}>
      <label className="grow">{saved ? t`${label} (guardada y cifrada)` : label}<input value={key} onChange={(e) => setKey(e.target.value)} type="password" autoComplete="off" /></label>
      <button disabled={!server || (!key && !saved)}>{key || !saved ? t`Guardar` : t`Borrar`}</button>
    </form>
  )
}
/** Nothing until it is known: "not available" would be a lie. */
const State = ({ ready, children }: { ready: boolean; children: ReactNode }) => <p className={ready ? 'good' : 'note'} role="status">{children}</p>

const IMAGE_PROVIDERS = ['openai', 'gemini', 'xai'] as const
const MAIL = { 'imap.gmail.com': 'Gmail', 'imap.mail.yahoo.com': 'Yahoo', 'imap.mail.me.com': 'iCloud' }

export function Connections() {
  const { ai, email, images, voice } = useApp((s) => s.settings)
  const secrets = useApp((s) => s.host?.secrets)
  const [tools, , waiting] = useTools()
  const ready = (name: string) => !!tools?.some((tool) => tool.name === name)
  const [server, setServer] = useState(email.server)
  const [user, setUser] = useState(email.user)
  const hasEleven = !!secrets?.includes('elevenlabs')
  const [voices] = useLoad(async () => (hasEleven ? call('speech:voices').catch(errorText) : null), [secrets])
  const base = (id: keyof typeof PROVIDERS) => URL.parse(ai.baseUrl[id] || PROVIDERS[id].baseUrl)?.origin // the conversation uses the same key
  const origin = images.provider && base(images.provider)
  return (
    <div className="stack">
      {waiting}
      <h3>{t`Búsqueda en Internet`}</h3>
      {tools && <State ready={ready('web_search')}>{ready('web_search') ? t`Lista. Prueba «busca en internet» y lo que quieras saber.` : t`El buscador viene en la infraestructura de Docker y no está en marcha.`}</State>}

      <h3>{t`Correo`}</h3>
      {tools && <State ready={ready('read_email')}>{ready('read_email') ? t`Listo. Prueba «lee mi correo».` : t`Guarda la dirección, el servidor y la contraseña.`}</State>}
      <form className="stack" onSubmit={(e) => (e.preventDefault(), void patch({ email: { server: server.trim(), user: user.trim() } }))}>
        <label>{t`Dirección de correo`}<input value={user} onChange={(e) => setUser(e.target.value)} type="email" autoComplete="off" /></label>
        <div className="row">
          <label className="grow">{t`Servidor IMAP`}<input value={server} onChange={(e) => setServer(e.target.value)} list="imap" placeholder="imap.gmail.com" /></label>
          <datalist id="imap">{Object.entries(MAIL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</datalist>
          <button disabled={server.trim() === email.server && user.trim() === email.user}>{t`Guardar`}</button>
        </div>
      </form>
      <Key id="email" server={email.server} label={t`Contraseña de aplicación`} />
      <p className="note">{t`Solo leo la bandeja de entrada: no marco, envío ni borro nada. Gmail, Yahoo e iCloud piden una contraseña de aplicación, que se crea en la seguridad de tu cuenta. Outlook.com ya no admite contraseñas y no funciona.`}</p>
      <button disabled={!ready('read_email')} onClick={() => void submit('lee mi correo')}>{t`Probar`}</button>

      <h3>{t`Crear imágenes`}</h3>
      {tools && <State ready={ready('create_image')}>{ready('create_image') ? t`Listo. Prueba «crea una imagen de un faro de noche».` : t`Elige un proveedor y guarda su clave.`}</State>}
      <label>{t`Proveedor`}
        <select value={images.provider} onChange={(e) => void patch({ images: { provider: e.target.value as Settings['images']['provider'], model: '' } })}>
          <option value="">{t`Ninguno`}</option>
          {IMAGE_PROVIDERS.map((id) => <option key={id} value={id}>{PROVIDERS[id].label}</option>)}
        </select>
      </label>
      {images.provider && <>
        {origin
          ? <Key key={images.provider} id={images.provider} server={origin} label={t`Clave de ${PROVIDERS[images.provider].label}`} />
          : <p className="bad">{t`La dirección de ${PROVIDERS[images.provider].label} no es válida. Corrígela en el panel Inteligencia artificial.`}</p>}
        <label>{t`Modelo`}<input key={images.provider + images.model} defaultValue={images.model} placeholder={t`El recomendado`} onBlur={(e) => e.target.value.trim() !== images.model && void patch({ images: { model: e.target.value.trim() } })} /></label>
        <p className="warning">{t`La descripción sale hacia ${PROVIDERS[images.provider].label} y cada imagen se cobra en tu cuenta.`}</p>
      </>}

      <h3>{t`Voz de ElevenLabs (opcional)`}</h3>
      <p className="note">{t`JARVIS ya habla con Piper, en tu ordenador. Con esto, lo que diga pasa por ElevenLabs y gasta los créditos de tu cuenta.`}</p>
      <Key id="elevenlabs" server="api.elevenlabs.io" label={t`Clave`} />
      {typeof voices === 'string' && <p className="bad">ElevenLabs: {voices}.</p>}
      {Array.isArray(voices) && <>
        <label>{t`Voz`}
          <select value={voice.elevenVoice} onChange={(e) => void patch({ voice: { elevenVoice: e.target.value } })}>
            <option value="">{t`Elige una`}</option>
            {voices.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
          </select>
        </label>
        <label className="check"><input type="checkbox" checked={voice.engine === 'elevenlabs'} disabled={!voice.elevenVoice} onChange={(e) => void patch({ voice: { engine: e.target.checked ? 'elevenlabs' : 'piper' } })} />{t`Hablar con esta voz`}</label>
        <button disabled={voice.engine !== 'elevenlabs'} onClick={() => attempt(player.speak(t`Todos los sistemas funcionan con normalidad.`))}>{t`Probar`}</button>
      </>}
    </div>
  )
}

const SWIPES = { 'deslizar arriba': 'M12 19V5M6 11l6-6 6 6', 'deslizar abajo': 'M12 5v14M6 13l6 6 6-6', 'deslizar izquierda': 'M19 12H5M11 6l-6 6 6 6', 'deslizar derecha': 'M5 12h14M13 6l6 6-6 6' }
const SWIPE_LABELS: Record<string, string> = texts({ 'deslizar arriba': 'Deslizar arriba', 'deslizar abajo': 'Deslizar abajo', 'deslizar izquierda': 'Deslizar a la izquierda', 'deslizar derecha': 'Deslizar a la derecha' })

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
  const running = useRef(false)
  // One thing at a time: until the new picture is here, a tap would land on what is not there any more.
  const run = useCallback((work: () => Promise<unknown>) => {
    if (running.current) return
    running.current = true
    setBusy(true)
    setError('')
    work().then(look).catch((e) => setError(errorText(e))).finally(() => (setBusy(false), void (running.current = false)))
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
      <p>{t`Para manejar un teléfono Android desde aquí:`}</p>
      <ol className="plain">
        <li>{t`Instala en el ordenador las «platform-tools» de Android, de developer.android.com/tools/releases/platform-tools, y añade su carpeta al PATH.`}</li>
        <li>{t`En el teléfono, activa la depuración USB en las opciones de desarrollador.`}</li>
        <li>{t`Conéctalo por USB y acepta el permiso en su pantalla.`}</li>
      </ol>
      <button onClick={() => attempt(refreshHost())}>{t`Buscar de nuevo`}</button>
      <p className="note">{t`Con un iPhone no es posible.`}</p>
    </div>
  )
  return (
    <div className="stack">
      {error && <p className="bad" role="status">{error}</p>}
      {image && <img className="phone" src={image} onClick={tap} alt={t`Pantalla del teléfono. Pulsa en ella para tocar ese punto`} />}
      <div className="row">
        <button disabled={busy} onClick={() => act('atras')}>{t`Atrás`}</button>
        <button disabled={busy} onClick={() => act('inicio')}>{t`Inicio`}</button>
        {Object.entries(SWIPES).map(([action, d]) => <button key={action} disabled={busy} onClick={() => act(action)} aria-label={SWIPE_LABELS[action]}><svg viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg></button>)}
        <button disabled={busy} onClick={() => run(async () => {})}>{busy ? t`Espera...` : t`Actualizar`}</button>
      </div>
      <form className="row" onSubmit={(e) => (e.preventDefault(), act('abrir', app), setApp(''))}>
        <label className="grow">{t`Abrir aplicación`}<input value={app} onChange={(e) => setApp(e.target.value)} placeholder="whatsapp" maxLength={100} /></label>
        <button disabled={busy || !app.trim()}>{t`Abrir`}</button>
      </form>
      <form className="row" onSubmit={(e) => (e.preventDefault(), act('escribir', text), setText(''))}>
        <label className="grow">{t`Escribir en el teléfono, sin acentos`}<input value={text} onChange={(e) => setText(e.target.value)} maxLength={500} /></label>
        <button disabled={busy || !text}>{t`Escribir`}</button>
      </form>
    </div>
  )
}
