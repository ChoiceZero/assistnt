import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { locale, t, texts } from '../../shared/i18n'
import { MODES, PANELS, type CoreState, type Mode, type PanelId } from '../../shared/types'
import { Hologram } from '../holograms/Hologram'
import { answerConfirm, listen, setMode, start, stopTalking, submit } from '../jarvis'
import { closePanel, closePanels, openPanel } from '../panels'
import { coreState, live, set, useApp } from '../store'
import { accent, useLight } from '../theme'
import { Ask } from './ask'
import { CONTENT } from './contents'
import { Panel } from './Panel'
import { Setup } from './setup'

const STATE_TEXT: Record<CoreState, string> = texts({
  idle: 'En espera', listening: 'Escuchando', processing: 'Transcribiendo', thinking: 'Pensando',
  speaking: 'Hablando', executing: 'Ejecutando', error: 'Error',
})
const IDS = Object.keys(PANELS) as PanelId[]

function Indicators() {
  const s = useApp((s) => s)
  const items: { id: PanelId; label: string; value: string; tone: 'on' | 'off' | 'bad' | 'live' }[] = [
    { id: 'ia', label: t`IA`, value: s.ai?.online ? (s.ai.modelReady ? s.ai.model : t`Sin modelo`) : t`Sin conexión`, tone: s.ai?.modelReady ? 'on' : 'bad' },
    { id: 'configuracion', label: t`Micrófono`, value: s.mic === 'on' ? (s.awaiting ? t`Te escucho` : t`Activo`) : s.mic === 'error' ? t`Error` : t`Apagado`, tone: s.mic === 'on' ? 'live' : s.mic === 'error' ? 'bad' : 'off' },
    { id: 'camara', label: t`Cámara`, value: s.camera === 'ACTIVE' ? t`Activa` : s.camera === 'ERROR' ? t`Error` : s.camera === 'DISABLED' ? t`Apagada` : t`Preparando`, tone: s.camera === 'ACTIVE' ? 'live' : s.camera === 'ERROR' ? 'bad' : 'off' },
    { id: 'gestos', label: t`Gestos`, value: s.hands ? s.handCount === 1 ? t`1 mano` : t`${s.handCount} manos` : t`Apagados`, tone: s.hands ? 'on' : 'off' },
    { id: 'memoria', label: t`Memoria`, value: t`Local`, tone: 'on' },
    { id: 'supervision', label: t`Permisos`, value: { preguntar: t`Pregunta todo`, elegir: t`Pregunta`, aceptar: t`Acepta todo` }[s.settings.supervision.level], tone: s.settings.supervision.level === 'aceptar' ? 'bad' : 'on' },
  ]
  return (
    <ul className="indicators">
      {items.map((i) => (
        <li key={i.id}>
          <button className={`indicator ${i.tone}`} onClick={() => openPanel(i.id)} title={t`Abrir ${PANELS[i.id]}`}>
            <span className="dot" />{i.label}<b>{i.value}</b>
          </button>
        </li>
      ))}
    </ul>
  )
}

const RAIL: [PanelId, string][] = [
  ['ventanas', 'M4 5h16v14H4zM4 9h16M7 7h.01M10 7h.01'],
  ['conversacion', 'M4 5h16v11H9l-5 4zM8 9h8M8 12h5'],
  ['memoria', 'M7 7h10v10H7zM10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4'],
  ['camara', 'M3 7h12v10H3zM15 11l6-3v8l-6-3'],
  ['rutinas', 'M12 4a8 8 0 1 0 8 8M12 8v4l3 2M16 3l4 1-1 4'],
  ['escritorio', 'M3 4h18v12H3zM8 20h8M12 16v4'],
  ['telefono', 'M7 3h10v18H7zM11 18h2'],
  ['conexiones', 'M9 7H7a5 5 0 0 0 0 10h2M15 7h2a5 5 0 0 1 0 10h-2M8 12h8'],
  ['seguridad', 'M12 3l8 3v6c0 5-3.5 7.5-8 9-4.5-1.5-8-4-8-9V6zM9 12l2 2 4-4'],
  ['configuracion', 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4'],
]
const Icon = ({ d }: { d: string }) => <svg viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg>

/** The panels used most, always in the same place. The rest are behind "Todos". */
function Rail() {
  const panels = useApp((s) => s.panels)
  const menu = useApp((s) => s.menu)
  const none = useApp((s) => s.order.length === 0)
  const windows = useApp((s) => s.windows.length > 0)
  return (
    <nav className="rail" aria-label={t`Paneles`}>
      <button aria-pressed={none} onClick={closePanels} title={t`Cerrar todos los paneles`}><Icon d="M4 11l8-7 8 7v9h-5v-6H9v6H4z" />{t`Inicio`}</button>
      {RAIL.filter(([id]) => id !== 'ventanas' || windows).map(([id, d]) => (
        <button key={id} aria-pressed={panels[id].open} onClick={() => (panels[id].open ? closePanel(id) : openPanel(id))}><Icon d={d} />{id === 'configuracion' ? t`Ajustes` : PANELS[id]}</button>
      ))}
      <button className="menu-button" onClick={() => set({ menu: !menu })} aria-expanded={menu}><Icon d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z" />{t`Todos`}</button>
    </nav>
  )
}

function Clock() {
  const mode = useApp((s) => MODES[s.settings.mode])
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(timer)
  }, [])
  return <p className="clock">{mode}<time>{now.toLocaleTimeString(locale())}</time>{now.toLocaleDateString(locale(), { weekday: 'short', day: 'numeric', month: 'short' })}</p>
}

function CommandBar() {
  const [text, setText] = useState('')
  const send = (said: string) => (void submit(said), setText(''))
  const state = useApp(coreState)
  const { heard, awaiting, micOff, wake } = useStatus()
  const busy = state === 'speaking' || state === 'thinking' || state === 'executing'
  const hint = awaiting ? t`Dime` : heard || (micOff ? t`Escribe una orden` : t`Di «${wake}» o escribe una orden`)
  return (
    <form className="command" onSubmit={(e) => (e.preventDefault(), send(text))}>
      <button type="button" className={`mic ${awaiting ? 'active' : ''}`} onClick={() => void listen()} aria-pressed={awaiting} aria-label={t`Hablar sin decir la palabra de activación`}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3ZM6 11a6 6 0 0 0 12 0M12 17v4" /></svg>
      </button>
      <Ask value={text} change={setText} send={send} placeholder={hint} aria-label={t`Orden`} />
      {busy ? <button type="button" onClick={stopTalking}>{t`Detener`}</button> : <button disabled={!text.trim()}>{t`Enviar`}</button>}
    </form>
  )
}
function useStatus() {
  const heard = useApp((s) => s.heard)
  const awaiting = useApp((s) => s.awaiting)
  const micOff = useApp((s) => s.mic !== 'on' || !s.settings.voice.wakeEnabled)
  const wake = useApp((s) => s.settings.voice.wakeWord)
  return { heard, awaiting, micOff, wake: wake.toUpperCase() }
}

/** Opened with an open palm or from the button; every entry is a plain button, so a pinch presses it. */
function Menu() {
  const panels = useApp((s) => s.panels)
  return (
    <div className="menu" role="menu" onClick={(e) => e.target === e.currentTarget && set({ menu: false })}>
      {IDS.map((id, i) => {
        // Down the right side, up the left: even rows, so the buttons never overlap however many there are.
        const right = Math.ceil(IDS.length / 2)
        const y = i < right ? (2 * i) / (right - 1) - 1 : 1 - (2 * (i - right)) / (IDS.length - right - 1)
        const x = (i < right ? 1 : -1) * (0.42 + 0.58 * Math.sqrt(1 - y * y))
        return (
          <button key={id} role="menuitem" className={panels[id].open ? 'open' : ''} style={{ '--x': x, '--y': y } as CSSProperties}
            onClick={() => (panels[id].open ? closePanel(id) : openPanel(id))}>
            {PANELS[id]}
          </button>
        )
      })}
      <button className="menu-close" onClick={() => set({ menu: false })}>{t`Cerrar`}</button>
    </div>
  )
}

function Confirm({ question }: { question: string }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const no = useRef<HTMLButtonElement>(null)
  // On its own the dialog puts the focus on the question, because it can scroll.
  useEffect(() => (dialog.current?.showModal(), no.current?.focus()), [])
  return (
    <dialog ref={dialog} className="confirm" onCancel={(e) => (e.preventDefault(), answerConfirm(false))}>
      <h2>{t`Necesito tu permiso`}</h2>
      <p>{question}</p>
      <div>
        <button ref={no} onClick={() => answerConfirm(false)}>{t`No`}</button>
        <button className="danger" onClick={() => answerConfirm(true)}>{t`Sí, adelante`}</button>
      </div>
    </dialog>
  )
}

function Cursor() {
  const el = useRef<HTMLDivElement>(null)
  const asking = useApp((s) => s.confirm?.id)
  // Re-shown so it stays above the confirmation dialog, which opens in the top layer.
  useEffect(() => {
    el.current?.showPopover()
    return () => el.current?.hidePopover()
  }, [asking])
  useEffect(() => {
    let frame = 0
    const move = () => {
      const { x, y, seen, pinched } = live.cursor
      const node = el.current!
      node.style.transform = `translate(${x * innerWidth}px, ${y * innerHeight}px)`
      node.style.opacity = performance.now() - seen < 300 ? '1' : '0'
      node.classList.toggle('pinched', pinched)
      frame = requestAnimationFrame(move)
    }
    move()
    return () => cancelAnimationFrame(frame)
  }, [])
  return <div ref={el} popover="manual" className="cursor" aria-hidden="true" />
}

/** Shown until the container answers. The first time it has to be built, which takes several minutes. */
function Infra() {
  const { state, detail } = useApp((s) => s.infra)
  if (state === 'online') return null
  return (
    <section className="infra" role="status">
      <h2>{state === 'error' ? t`No he podido preparar la infraestructura` : state === 'stopped' ? detail : t`Preparando la infraestructura`}</h2>
      <p>{state === 'stopped' ? t`Sin él no hay voz, IA ni rutinas. Tus datos siguen guardados.` : detail}</p>
      {state !== 'starting' ? <button onClick={() => void start()}>{state === 'error' ? t`Reintentar` : t`Arrancar`}</button> : <p className="note">{t`La primera vez descarga unos gigas y puede tardar varios minutos.`}</p>}
    </section>
  )
}

export function App() {
  const state = useApp(coreState)
  const ui = useApp((s) => s.settings.ui)
  const light = useLight(ui.look)
  useLayoutEffect(() => void document.documentElement.classList.toggle('light', light), [light])
  const mode = useApp((s) => s.settings.mode)
  const order = useApp((s) => s.order)
  const menu = useApp((s) => s.menu)
  const confirm = useApp((s) => s.confirm)
  const setup = useApp((s) => s.setup && s.infra.state === 'online')
  const cameraOn = useApp((s) => s.camera === 'ACTIVE')
  return (
    <div className={`app mode-${mode} state-${state}`} style={{ '--accent': accent(ui, light).join(' '), '--dim': ui.brightness, '--glass': ui.opacity, '--motion': ui.motion, '--scale': ui.scale } as CSSProperties}>
      {ui.hologram && <Hologram key={String(light)} light={light} />}
      <header>
        <h1>J.A.R.V.I.S.</h1>
        <Indicators />
        <label className="mode">{t`Modo`}
          <select value={mode} onChange={(e) => void setMode(e.target.value as Mode)}>
            {Object.entries(MODES).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>
      </header>
      <p className="core-state" role="status">{STATE_TEXT[state]}</p>
      <Rail />
      <main className="stage">
        {/* Fixed DOM order: moving a node while it is being dragged would drop the pointer. Depth comes from z-index. */}
        {IDS.filter((id) => order.includes(id)).map((id) => {
          const Content = CONTENT[id]
          return <Panel key={id} id={id}><Content /></Panel>
        })}
      </main>
      <Infra />
      {menu && <Menu />}
      <footer>
        <p className={`on-air ${cameraOn ? '' : 'hidden'}`} role="status">{cameraOn && t`Cámara encendida`}</p>
        <CommandBar />
        {ui.clock ? <Clock /> : <span />}
      </footer>
      {confirm && <Confirm key={confirm.id} question={confirm.question} />}
      {setup && <Setup />}
      <Cursor />
    </div>
  )
}
