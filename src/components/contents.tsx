import { useCallback, useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react'
import { locale, t, texts, tr } from '../../shared/i18n'
import { isLocal, PROVIDERS, type ProviderId } from '../../shared/providers'
import { CATEGORIES, GESTURES, type Category, type Gesture, type Memory, type PanelId, type SystemInfo } from '../../shared/types'
import { mayAsk } from '../../shared/supervision'
import { call, host } from '../bridge'
import { camera, cameraOff, cameraOn, fail, handsOff, handsOn, openThread, patch, quitAll, refreshAi, refreshHost, restartServer, start, submit, tracker } from '../jarvis'
import { openPanel } from '../panels'
import { errorText, live, useApp } from '../store'
import { About } from './about'
import { Ask } from './ask'
import { Connections, Phone } from './connections'
import { Data } from './data'
import { Desk, Security } from './desk'
import { Help } from './help'
import { download, Models, Pulling } from './models'
import { RoutinesPanel } from './routines'
import { AllSettings, Settings } from './Settings'
import { AppsPanel } from './apps'
import { SkillsPanel } from './skills'
import { Supervision } from './supervision'
import { ThreadsPanel } from './threads'
import { Windows } from './windows'

export const attempt = (work: Promise<unknown>) => void work.catch((e) => fail(errorText(e)))

/** What a list says while it has nothing to show: that it is coming, once it takes a moment, or what went wrong. */
function Waiting({ problem, retry }: { problem: string; retry: () => void }) {
  const [late, setLate] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setLate(true), 300)
    return () => clearTimeout(timer)
  }, [])
  if (problem) return <div className="row" role="alert"><p className="grow bad">{problem}</p><button onClick={retry}>{t`Reintentar`}</button></div>
  return late ? <p className="empty" role="status">{t`Cargando...`}</p> : null
}

/**
 * Loads something now, when `deps` or the connection change and, optionally, every few seconds.
 * The third value goes where the data would: nothing if there is data, or why there is none.
 */
export function useLoad<T>(work: () => Promise<T>, deps: unknown[], every = 0): [T | null, () => void, ReactNode] {
  const [data, setData] = useState<T | null>(null)
  const [problem, setProblem] = useState('')
  const online = useApp((s) => s.infra.state === 'online')
  const last = useRef(0)
  const busy = useRef(false)
  // An answer that arrives after a later one, or once nobody is looking, is old.
  const load = useCallback(() => {
    const mine = ++last.current
    busy.current = true
    const answer = (show: () => void) => {
      if (mine !== last.current) return
      busy.current = false
      show()
    }
    void work().then((d) => answer(() => (setData(d), setProblem(''))), (e) => answer(() => setProblem(errorText(e))))
  }, deps)
  useEffect(() => {
    load()
    const timer = every ? setInterval(() => busy.current || load(), every) : 0 // or a slow answer would always be old
    return () => (clearInterval(timer), void last.current++)
  }, [load, online, every])
  return [data, load, data !== null && !problem ? null : <Waiting problem={problem} retry={load} />]
}
/** What JARVIS can do right now. It depends on the keys, the accounts and what this computer has. */
export function useTools() {
  const host = useApp((s) => s.host)
  const { email, images } = useApp((s) => s.settings)
  return useLoad(() => call('tools:list'), [host, email, images])
}
const systemInfo = () => host.act('system_info').then((r) => JSON.parse(r) as SystemInfo)

export const Facts = ({ rows }: { rows: [string, ReactNode][] }) => (
  <dl className="facts">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
)
export const Meter = ({ label, value, text }: { label: string; value: number; text: string }) => (
  <div className="meter"><span>{label}</span><b>{text}</b><progress max={1} value={value} aria-label={label} /></div>
)

function Conversation() {
  const messages = useApp((s) => s.messages)
  const ai = useApp((s) => s.ai)
  const [text, setText] = useState('')
  const send = (said: string) => (void submit(said), setText(''))
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => void end.current?.scrollIntoView({ block: 'end' }), [messages])
  return (
    <div className="talk">
      <p className="note">{ai ? `${PROVIDERS[ai.provider].label}, ${ai.local ? t`en tu ordenador` : t`servicio externo`}${PROVIDERS[ai.provider].kind === 'cli' ? '' : `, ${ai.model || t`sin modelo`}`}` : t`Comprobando el motor...`}</p>
      <div className="talk-log">
      {!messages.length && <p className="empty">{t`Prueba con «abre la calculadora», «activa cámara», «recuerda que el dentista es el martes» o pregunta lo que quieras.`}</p>}
      <div className="chat" role="log">
        {messages.map((m) => <p key={m.id} className={`${m.from} ${m.status ?? ''}`}>{m.text}{m.image && <img src={m.image} alt={m.text} />}{m.from === 'action' && <span className="sr"> {m.status === 'ok' ? t`hecho` : m.status === 'error' ? t`ha fallado` : t`en curso`}</span>}</p>)}
        <div ref={end} />
      </div>
      <div className="row">
        {!!messages.length && <button className="quiet" onClick={() => attempt(openThread(0))}>{t`Conversación nueva`}</button>}
        <button className="quiet" onClick={() => openPanel('hilos')}>{t`Otras conversaciones`}</button>
      </div>
      </div>
      <form className="row" onSubmit={(e) => (e.preventDefault(), send(text))}>
        <Ask className="grow" value={text} change={setText} send={send} placeholder={t`Escribe una orden o una pregunta`} aria-label={t`Mensaje`} />
        <button disabled={!text.trim()}>{t`Enviar`}</button>
      </form>
    </div>
  )
}

/** One form per provider: a half-written address or key must never end up in another one. */
function Brain() {
  const id = useApp((s) => s.settings.ai.provider)
  return <Engine key={id} id={id} />
}
function Engine({ id }: { id: ProviderId }) {
  const ai = useApp((s) => (s.ai?.provider === id ? s.ai : null))
  const settings = useApp((s) => s.settings.ai)
  const busy = useApp((s) => !!s.pull)
  const [key, setKey] = useState('')
  const p = PROVIDERS[id]
  const url = settings.baseUrl[id] || p.baseUrl
  const [draft, setDraft] = useState(url)
  useEffect(() => setDraft(url), [url])
  const model = settings.model[id] || p.model || ''
  const local = isLocal(url)
  const origin = URL.parse(url)?.origin
  const groups: [string, ProviderId[]][] = [
    [t`En este ordenador`, (Object.keys(PROVIDERS) as ProviderId[]).filter((k) => isLocal(PROVIDERS[k].baseUrl) && !PROVIDERS[k].agent)],
    [t`Agentes`, (Object.keys(PROVIDERS) as ProviderId[]).filter((k) => PROVIDERS[k].agent)],
    [t`Servicios externos`, (Object.keys(PROVIDERS) as ProviderId[]).filter((k) => !isLocal(PROVIDERS[k].baseUrl) && !PROVIDERS[k].agent)],
  ]
  return (
    <div className="stack">
      <label>{t`Motor`}
        <select value={id} onChange={(e) => void patch({ ai: { provider: e.target.value as ProviderId } })}>
          {groups.map(([label, ids]) => <optgroup key={label} label={label}>{ids.map((k) => <option key={k} value={k}>{PROVIDERS[k].label}</option>)}</optgroup>)}
        </select>
      </label>
      {!local && <p className="warning">{t`Con este motor, lo que digas, los recuerdos relacionados y los resultados de las herramientas salen de tu ordenador hacia ${p.label}. Puede tener coste.`}</p>}
      {p.agent && <p className="note">{t`${p.label} usa sus propias herramientas y permisos. Las órdenes directas de JARVIS siguen funcionando.`}</p>}
      <p className={ai?.modelReady ? 'good' : 'bad'} role="status">{ai ? ai.detail : t`Comprobando...`}</p>
      <p className="note">{tr(p.help)}</p>

      {p.kind !== 'cli' && <>
      <label>{t`Modelo`}
        {ai?.models.length
          ? <select value={model} onChange={(e) => void patch({ ai: { model: { [id]: e.target.value } } })}>
              {!ai.models.includes(model) && <option value={model}>{model || t`Elige uno`}</option>}
              {ai.models.map((m) => <option key={m}>{m}</option>)}
            </select>
          : <input defaultValue={model} key={id + model} onBlur={(e) => e.target.value !== model && void patch({ ai: { model: { [id]: e.target.value.trim() } } })} />}
      </label>
      {id === 'ollama' && ai?.online && (
        <div className="row">
          {!ai.modelReady && <button disabled={busy || !model} onClick={() => download(model)}>{t`Descargar`}</button>}
          <button onClick={() => openPanel('modelos')}>{t`Descargar o borrar modelos`}</button>
        </div>
      )}
      <Pulling />

      <form className="row" onSubmit={(e) => (e.preventDefault(), void patch({ ai: { baseUrl: { [id]: draft.trim() === p.baseUrl ? '' : draft.trim() } } }))}>
        <label className="grow">{t`Dirección`}<input value={draft} onChange={(e) => setDraft(e.target.value)} type="url" /></label>
        <button disabled={draft === url}>{t`Guardar`}</button>
      </form>
      {!origin && <p className="bad">{t`Esa dirección no es válida.`}</p>}
      {id !== 'ollama' && origin && (
        <form className="row" onSubmit={(e) => (e.preventDefault(), attempt(host.setSecret(id, origin, key).then(() => setKey('')).then(refreshHost).then(refreshAi)))}>
          <label className="grow">{ai?.hasKey ? t`Clave (guardada y cifrada)` : p.needsKey ? t`Clave (necesaria)` : t`Clave (opcional)`}<input value={key} onChange={(e) => setKey(e.target.value)} type="password" autoComplete="off" /></label>
          <button disabled={!key && !ai?.hasKey}>{key || !ai?.hasKey ? t`Guardar` : t`Borrar`}</button>
        </form>
      )}
      </>}
      <button className="quiet" onClick={() => attempt(refreshAi())}>{t`Comprobar conexión`}</button>
    </div>
  )
}

function MemoryRow({ m }: { m: Memory }) {
  const [text, setText] = useState(m.text)
  useEffect(() => setText(m.text), [m.text])
  const [sure, setSure] = useState(false)
  const save = (done = m.done) => attempt(call('memory:update', m.id, text, done))
  return (
    <li className={m.done ? 'done' : ''}>
      {m.category === 'tarea' && <input type="checkbox" checked={m.done} onChange={(e) => save(e.target.checked)} aria-label={t`Completar: ${m.text}`} />}
      <input value={text} onChange={(e) => setText(e.target.value)} onBlur={() => (text.trim() ? text !== m.text && save() : setText(m.text))} aria-label={CATEGORIES[m.category]} maxLength={1000} />
      {sure
        ? <><button className="danger" onClick={() => attempt(call('memory:remove', m.id))}>{t`Borrar`}</button><button onClick={() => setSure(false)}>{t`No`}</button></>
        : <button className="quiet" onClick={() => setSure(true)}>{t`Olvidar`}</button>}
    </li>
  )
}
function MemoryPanel() {
  const version = useApp((s) => s.memoryVersion)
  const [query, setQuery] = useState('')
  const [text, setText] = useState('')
  const [category, setCategory] = useState<Category>('personal')
  const [memories, , waiting] = useLoad(() => call('memory:list', query), [query, version])
  const [sure, setSure] = useState(false)
  return (
    <div className="stack">
      <form className="row" onSubmit={(e) => (e.preventDefault(), attempt(call('memory:save', category, text).then(() => setText(''))))}>
        <input className="grow" value={text} onChange={(e) => setText(e.target.value)} placeholder={t`Algo que deba recordar`} aria-label={t`Nuevo recuerdo`} maxLength={1000} />
        <select value={category} onChange={(e) => setCategory(e.target.value as Category)} aria-label={t`Categoría`}>{Object.entries(CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <button disabled={!text.trim()}>{t`Guardar`}</button>
      </form>
      <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t`Buscar en la memoria`} aria-label={t`Buscar en la memoria`} maxLength={200} />
      {waiting}
      {memories?.length === 0 && <p className="empty">{query ? t`Nada coincide con la búsqueda.` : t`Todavía no guardo nada. Solo recuerdo lo que me pidas.`}</p>}
      {(Object.keys(CATEGORIES) as Category[]).map((c) => {
        const list = memories?.filter((m) => m.category === c) ?? []
        return list.length > 0 && <section key={c}><h3>{CATEGORIES[c]}</h3><ul className="memories">{list.map((m) => <MemoryRow key={m.id} m={m} />)}</ul></section>
      })}
      {!!memories?.length && !query && (sure
        ? <div className="row"><span className="grow">{t`¿Borrar todos los recuerdos? No se puede deshacer.`}</span><button onClick={() => setSure(false)}>{t`No`}</button><button className="danger" onClick={() => (setSure(false), attempt(call('memory:clear')))}>{t`Borrar todo`}</button></div>
        : <button className="quiet" onClick={() => setSure(true)}>{t`Borrar toda la memoria`}</button>)}
    </div>
  )
}

const gb = (n: number) => `${(n / 1024 ** 3).toFixed(n > 1024 ** 4 / 10 ? 0 : 1)} GB`
function SystemMeters({ info }: { info: SystemInfo }) {
  return (
    <>
      <Meter label={t`Procesador`} value={info.cpuLoad / 100} text={`${info.cpuLoad} %`} />
      <Meter label={t`Memoria`} value={1 - info.memFree / info.memTotal} text={t`${gb(info.memTotal - info.memFree)} de ${gb(info.memTotal)}`} />
      <Meter label={t`Disco`} value={1 - info.diskFree / info.diskTotal} text={t`${gb(info.diskFree)} libres`} />
    </>
  )
}
function System() {
  const [info, , waiting] = useLoad(systemInfo, [], 3000)
  return (
    <div className="stack">
      {waiting}
      {info && <SystemMeters info={info} />}
      {info && <Facts rows={[[t`Sistema`, info.os], [t`Equipo`, info.host], [t`Procesador`, t`${info.cpu}, ${info.cores} hilos`], [t`Gráfica`, info.gpu], [t`Encendido`, `${Math.floor(info.uptime / 3600)} h ${Math.floor((info.uptime % 3600) / 60)} min`]]} />}
    </div>
  )
}

function CameraPanel() {
  const state = useApp((s) => s.camera)
  const error = useApp((s) => s.cameraError)
  const hands = useApp((s) => s.hands)
  const holder = useRef<HTMLDivElement>(null)
  const overlay = useRef<HTMLCanvasElement>(null)
  const [stats, setStats] = useState(tracker.stats)
  useEffect(() => {
    holder.current?.prepend(camera.video)
    return () => camera.park()
  }, [])
  useEffect(() => {
    if (state !== 'ACTIVE') return
    let frame = 0
    let then = 0
    const draw = (now: number) => {
      frame = requestAnimationFrame(draw)
      const canvas = overlay.current!
      canvas.width = camera.video.videoWidth
      canvas.height = camera.video.videoHeight
      const g = canvas.getContext('2d')!
      g.fillStyle = '#8fe9ff'
      for (const h of live.hands) for (const p of h.points) g.fillRect((p.x / live.aspect) * canvas.width - 3, p.y * canvas.height - 3, 6, 6)
      if (now - then > 500) {
        then = now
        setStats({ ...tracker.stats })
      }
    }
    frame = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(frame)
  }, [state])
  const active = state === 'ACTIVE'
  return (
    <div className="stack">
      <div ref={holder} className={`video ${active ? '' : 'off'}`}><canvas ref={overlay} />{!active && <p>{error || (state === 'DISABLED' ? t`La cámara está apagada` : t`Preparando la cámara...`)}</p>}</div>
      <div className="row">
        <button onClick={() => (active ? cameraOff() : attempt(cameraOn()))} disabled={!active && state !== 'DISABLED' && state !== 'ERROR'}>{active ? t`Apagar cámara` : t`Activar cámara`}</button>
        <button disabled={!active} onClick={() => attempt(hands ? handsOff() : handsOn())}>{hands ? t`Desactivar manos` : t`Activar manos`}</button>
      </div>
      {hands && <Facts rows={[[t`Análisis`, t`${stats.fps.toFixed(0)} por segundo`], [t`Latencia`, `${stats.ms.toFixed(0)} ms (${stats.delegate})`], [t`Fotogramas descartados`, stats.dropped]]} />}
      <p className="note">{t`La imagen se analiza en tu ordenador. No se guarda ni se envía.`}</p>
    </div>
  )
}

const USE: Record<Gesture, string> = texts({
  OPEN_PALM: 'Abre el menú de paneles', CLOSED_FIST: 'Cierra el menú o el panel activo', PINCH: 'Pulsa; si la mantienes, arrastra',
  HORIZONTAL_MOVE: 'Con la palma abierta, desplaza el panel', VERTICAL_MOVE: 'Con la palma abierta, desplaza el panel',
  TWO_HANDS_SPREAD: 'Amplía el panel activo', TWO_HANDS_CONTRACT: 'Reduce el panel activo',
})
function Gestures() {
  const current = useApp((s) => s.gesture)
  const hands = useApp((s) => s.hands)
  const active = useApp((s) => s.settings.gestures.active)
  const [message, setMessage] = useState('')
  const calibrate = async () => {
    // Midway between this person's closed pinch and relaxed hand.
    const sample = async (seconds: number) => {
      const seen: number[] = []
      for (let i = 0; i < seconds * 10; i++) {
        await new Promise((r) => setTimeout(r, 100))
        const h = live.hands[0]
        if (h) seen.push(Math.hypot(h.points[4].x - h.points[8].x, h.points[4].y - h.points[8].y, h.points[4].z - h.points[8].z) / h.size)
      }
      if (seen.length < 8) throw new Error(t`No he visto bien la mano. Acércala a la cámara y repite.`)
      return seen.sort((a, b) => a - b)[Math.floor(seen.length / 2)]
    }
    setMessage(t`Junta el pulgar y el índice y mantén la pinza...`)
    const closed = await sample(3)
    setMessage(t`Ahora abre la mano, relajada...`)
    const open = await sample(3)
    if (open - closed < 0.25) throw new Error(t`La pinza y la mano abierta se parecen demasiado. Repite exagerando el gesto.`)
    await patch({ gestures: { pinchOn: closed + (open - closed) * 0.25 } })
    setMessage(t`Calibrado para tu mano.`)
  }
  return (
    <div className="stack">
      {!hands && <p className="empty">{t`Activa la cámara para usar gestos.`}</p>}
      <ul className="gestures">
        {(Object.keys(GESTURES) as Gesture[]).map((g) => (
          <li key={g} className={current === g ? 'now' : ''}>
            <label><input type="checkbox" checked={active[g]} onChange={(e) => void patch({ gestures: { active: { [g]: e.target.checked } } })} /><span><b>{GESTURES[g]}</b>{USE[g]}</span></label>
          </li>
        ))}
      </ul>
      <button disabled={!hands} onClick={() => void calibrate().catch((e) => setMessage(errorText(e)))}>{t`Calibrar la pinza`}</button>
      <p className="note" role="status">{message || t`La sensibilidad y los tiempos están en Todos los ajustes.`}</p>
    </div>
  )
}

/** What JARVIS has done, newest first. */
export function ActionLog() {
  const executing = useApp((s) => s.executing)
  const [actions, reload, waiting] = useLoad(() => call('actions:list'), [executing])
  return (
    <>
      <h3>{t`Últimas acciones`}</h3>
      {waiting}
      {actions?.length === 0 && <p className="empty">{t`Aún no he ejecutado ninguna acción.`}</p>}
      <ul className="log">{actions?.slice(0, 20).map((a) => <li key={a.id} className={a.ok ? 'ok' : 'error'}><time>{new Date(a.at).toLocaleTimeString(locale())}</time> <b>{a.tool}</b> {a.result.split('\n')[0]}</li>)}</ul>
      {!!actions?.length && <button className="quiet" onClick={() => attempt(call('actions:clear').then(reload))}>{t`Borrar el historial de acciones`}</button>}
    </>
  )
}
function Tools() {
  const supervision = useApp((s) => s.settings.supervision)
  const [tools, , waiting] = useTools()
  return (
    <div className="stack">
      <ActionLog />
      <h3>{t`Lo que puedo hacer`}</h3>
      {waiting}
      <ul className="tools">{tools?.map((tool) => <li key={tool.name}>{tr(tool.description)}{mayAsk(supervision, tool) && <em>{t`pide permiso`}</em>}</li>)}</ul>
    </div>
  )
}

export function AgentPermissions() {
  const config = useApp((s) => s.host?.config)
  return (
    <>
      <label className="check"><input type="checkbox" checked={!!config?.allowEdits} onChange={(e) => attempt(host.allowEdits(e.target.checked).then(refreshHost))} />{t`Pueden modificar archivos en su carpeta de trabajo`}</label>
      <div className="row"><span className="grow path">{config?.workspace || t`Carpeta JARVIS de tu usuario`}</span><button onClick={() => attempt(host.pickWorkspace().then(refreshHost))}>{t`Cambiar carpeta`}</button></div>
    </>
  )
}

function AgentsPanel() {
  const agents = useApp((s) => s.host?.agents)
  const [chosen, choose] = useState('')
  const [task, setTask] = useState('')
  const [output, setOutput] = useState('')
  const [busy, setBusy] = useState(false)
  const installed = agents?.filter((a) => a.installed) ?? []
  const agent = installed.find((a) => a.id === chosen) ?? installed[0]
  const run = (work: Promise<string>) => {
    setBusy(true)
    setOutput('')
    work.then(setOutput, (e) => setOutput(errorText(e))).finally(() => setBusy(false))
  }
  return (
    <div className="stack">
      {agents && !installed.length && <p className="empty">{t`No encuentro ningún agente instalado. Instala uno de la lista e inicia sesión en él desde una terminal.`}</p>}
      {agent && (
        <form className="stack" onSubmit={(e) => (e.preventDefault(), run(call('agents:run', agent.id, task)))}>
          <label>{t`Agente`}<select value={agent.id} onChange={(e) => choose(e.target.value)}>{installed.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}</select></label>
          <label>{t`Tarea`}<textarea rows={4} value={task} onChange={(e) => setTask(e.target.value)} maxLength={8000} /></label>
          <div className="row">
            <button disabled={busy || !task.trim()}>{t`Encargar`}</button>
            {busy && <button type="button" onClick={() => attempt(host.cancelAgents())}>{t`Cancelar`}</button>}
            {agent.info.map((what) => <button type="button" key={what} disabled={busy} onClick={() => run(host.act('agent_info', { agent: agent.id, what }))}>{what[0].toUpperCase() + what.slice(1)}</button>)}
          </div>
        </form>
      )}
      {(busy || output) && <pre className="output" role="status">{busy ? t`Trabajando...` : output}</pre>}
      <button className="quiet" onClick={() => openPanel('habilidades')}>{t`Plugins y habilidades`}</button>
      <h3>{t`Permisos`}</h3>
      <AgentPermissions />
      {agent?.ownPermissions && <p className="warning">{t`${agent.label} ignora este ajuste: aplica los permisos de su propia configuración.`}</p>}
      <h3>{t`Compatibles`}</h3>
      <ul className="tools">{agents?.map((a) => <li key={a.id}>{a.label}<em>{a.installed ? t`instalado` : a.url.replace('https://', '')}</em></li>)}</ul>
      <button className="quiet" onClick={() => attempt(refreshHost())}>{t`Buscar de nuevo`}</button>
    </div>
  )
}

function Status() {
  const s = useApp((s) => s)
  const [info, , waiting] = useLoad(systemInfo, [], 5000)
  const [busy, setBusy] = useState(false)
  const run = (work: () => Promise<void>) => {
    setBusy(true)
    attempt(work().finally(() => setBusy(false)))
  }
  return (
    <div className="stack">
      {waiting}
      {info && <SystemMeters info={info} />}
      <Facts rows={[
        [t`Infraestructura`, s.infra.state === 'online' ? t`En marcha` : s.infra.detail],
        [t`Inteligencia`, s.ai ? `${PROVIDERS[s.ai.provider].label}. ${s.ai.detail}` : t`Comprobando...`],
        [t`Oído`, s.mic === 'error' ? s.micError : !s.speech?.stt ? t`Falta Whisper` : s.mic === 'on' ? t`Escuchando la palabra de activación` : t`Micrófono apagado`],
        [t`Voz`, !s.speech?.tts && s.settings.voice.engine === 'piper' ? t`Falta Piper` : s.settings.mode === 'silencioso' ? t`En silencio` : t`Lista`],
        [t`Cámara`, s.cameraError || (s.camera === 'ACTIVE' ? t`Activa` : t`Apagada`)],
      ]} />
      <h3>{t`Servidor de JARVIS`}</h3>
      <div className="row">
        {s.infra.state === 'online' ? <>
          <button disabled={busy} onClick={() => run(restartServer)}>{t`Reiniciar`}</button>
          <button disabled={busy} onClick={() => run(host.stopInfra)}>{t`Parar`}</button>
        </> : <button disabled={busy || s.infra.state === 'starting'} onClick={() => run(start)}>{s.infra.state === 'error' ? t`Reintentar` : t`Arrancar`}</button>}
        <button disabled={busy} onClick={() => run(quitAll)}>{t`Cerrar JARVIS y parar todo`}</button>
      </div>
      <p className="note">{t`El servidor tiene la voz, la IA, la memoria y las rutinas. Sigue en marcha al cerrar la ventana. Al pararlo se olvidan las conversaciones que no conserves.`}</p>
    </div>
  )
}

export const CONTENT: Record<PanelId, ComponentType> = {
  conversacion: Conversation, ventanas: Windows, hilos: ThreadsPanel, ia: Brain, modelos: Models, memoria: MemoryPanel, sistema: System, camara: CameraPanel, gestos: Gestures,
  herramientas: Tools, agentes: AgentsPanel, habilidades: SkillsPanel, programas: AppsPanel, estado: Status, configuracion: Settings,
  escritorio: Desk, telefono: Phone, conexiones: Connections, seguridad: Security, rutinas: RoutinesPanel, supervision: Supervision, ajustes: AllSettings, datos: Data, ayuda: Help, acerca: About,
}
