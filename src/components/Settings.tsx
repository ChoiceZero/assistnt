import { useEffect, useState, type ReactNode } from 'react'
import { locale, t, tr } from '../../shared/i18n'
import { at, FIELDS, kindOf, type Field, type Live, type Options } from '../../shared/fields'
import { PROVIDERS } from '../../shared/providers'
import { defaults, RANGES } from '../../shared/settings'
import { fold } from '../../shared/text'
import type { DeepPartial, Mode, Settings as Values } from '../../shared/types'
import { call, host } from '../bridge'
import { patch, refreshHost, setMode } from '../jarvis'
import { openPanel, resetPanels } from '../panels'
import { errorText, live, set, useApp } from '../store'
import { AgentPermissions, attempt, useLoad } from './contents'
import { LevelPicker } from './supervision'

const change = (path: string, value: unknown) =>
  // A mode does more than being saved: some turn the camera on.
  void (path === 'mode' ? setMode(value as Mode) : patch(path.split('.').reduceRight<unknown>((v, k) => ({ [k]: v }), value) as DeepPartial<Values>))

function useDevices(kind: MediaDeviceKind): Options {
  const [list, setList] = useState<MediaDeviceInfo[]>([])
  useEffect(() => {
    const load = () => void navigator.mediaDevices.enumerateDevices().then(setList)
    load()
    navigator.mediaDevices.addEventListener('devicechange', load)
    return () => navigator.mediaDevices.removeEventListener('devicechange', load)
  }, [])
  return [['', t`El predeterminado del sistema`], ...list.filter((d) => d.kind === kind && d.deviceId && d.deviceId !== 'default').map((d, i): [string, string] => [d.deviceId, d.label || t`Dispositivo ${i + 1}`])]
}
const names = (files: string[] = []): Options => files.map((f) => [f, f.replace(/^ggml-|\.(bin|onnx)$/g, '')])

function useLists(): Record<Live, Options> {
  const speech = useApp((s) => s.speech)
  const secrets = useApp((s) => s.host?.secrets)
  const hasEleven = !!secrets?.includes('elevenlabs')
  const [eleven] = useLoad(async () => (hasEleven ? call('speech:voices').catch(errorText) : null), [secrets])
  return {
    mics: useDevices('audioinput'), cameras: useDevices('videoinput'), whisper: names(speech?.models), piper: names(speech?.voices),
    eleven: [['', hasEleven ? t`Elige una` : t`Guarda antes la clave en Conexiones`], ...(Array.isArray(eleven) ? eleven.map((v): [string, string] => [v.id, v.name]) : [])],
  }
}

function Control({ f, lists }: { f: Field; lists: Record<Live, Options> }) {
  const provider = useApp((s) => s.settings.ai.provider)
  // Address and model are kept for each provider.
  const path = f.path === 'ai.model' || f.path === 'ai.baseUrl' ? `${f.path}.${provider}` : f.path
  const value = useApp((s) => at(s.settings, path))
  if (f.path === 'supervision.level') return <LevelPicker />
  const kind = kindOf(f)
  const label = tr(f.label)
  if (kind === 'toggle') return <label className="check"><input type="checkbox" checked={value as boolean} onChange={(e) => change(path, e.target.checked)} />{label}</label>
  if (kind === 'range') {
    const [min, max] = RANGES[path]
    return (
      <label className="range">{label}<output>{Number((value as number).toFixed(2)).toLocaleString(locale())}{f.unit}</output>
        <input type="range" min={min} max={max} step={f.step ?? 0.05} value={value as number} onChange={(e) => change(path, Number(e.target.value))} />
      </label>
    )
  }
  if (kind === 'color') return <label className="check"><input type="color" value={value as string} onChange={(e) => void patch({ ui: { accent: e.target.value, theme: 'propio' } })} />{label}</label>
  if (kind === 'choice') {
    const options = typeof f.options === 'string' ? lists[f.options] : f.options!
    const now = String(value)
    return (
      <label>{label}
        <select value={now} onChange={(e) => change(path, typeof value === 'number' ? Number(e.target.value) : e.target.value)}>
          {!options.some(([v]) => v === now) && <option value={now}>{now}</option>}
          {options.map(([v, text]) => <option key={v} value={v}>{tr(text)}</option>)}
        </select>
      </label>
    )
  }
  const text = (value as string | undefined) ?? ''
  const box = {
    defaultValue: text, maxLength: f.long ? 3900 : 490,
    placeholder: f.path === 'ai.baseUrl' ? PROVIDERS[provider].baseUrl : f.path === 'ai.model' ? PROVIDERS[provider].model ?? tr(f.placeholder!) : f.placeholder && tr(f.placeholder),
    onBlur: (e: { target: { value: string } }) => e.target.value.trim() !== text && change(path, e.target.value.trim()),
  }
  return <label>{label}{f.long ? <textarea key={path + text} rows={3} {...box} /> : <input key={path + text} {...box} />}</label>
}

function MicLevel() {
  const [level, setLevel] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => setLevel(live.level), 100)
    return () => clearInterval(timer)
  }, [])
  return <div className="meter"><span>{t`Nivel del micrófono`}</span><progress max={1} value={level} aria-label={t`Nivel del micrófono`} /></div>
}

function Programs() {
  const apps = useApp((s) => s.host?.config.apps)
  const [app, setApp] = useState('')
  return (
    <>
      <form className="row" onSubmit={(e) => (e.preventDefault(), attempt(host.addApp(app).then(() => setApp('')).then(refreshHost)))}>
        <label className="grow">{t`Nombre`}<input value={app} onChange={(e) => setApp(e.target.value)} placeholder="spotify" maxLength={60} /></label>
        <button disabled={!app.trim()}>{t`Elegir programa`}</button>
      </form>
      <ul className="tools">{apps?.map((a) => <li key={a}>{a}<button className="quiet" onClick={() => attempt(host.removeApp(a).then(refreshHost))}>{t`Quitar`}</button></li>)}</ul>
    </>
  )
}
export function Autostart() {
  const on = useApp((s) => !!s.host?.config.autostart)
  return <label className="check"><input type="checkbox" checked={on} onChange={(e) => attempt(host.autostart(e.target.checked).then(refreshHost))} />{t`Abrir JARVIS al iniciar sesión en el ordenador`}</label>
}
function Reset() {
  const [sure, setSure] = useState(false)
  return sure
    ? <div className="row"><span className="grow">{t`¿Volver a los ajustes de fábrica?`}</span><button onClick={() => setSure(false)}>{t`No`}</button><button className="danger" onClick={() => (setSure(false), attempt(call('settings:reset').then(resetPanels)))}>{t`Restablecer`}</button></div>
    : <button className="quiet" onClick={() => setSure(true)}>{t`Restablecer ajustes`}</button>
}

/** The ones people change. */
export function Settings() {
  const lists = useLists()
  return (
    <div className="stack">
      <button onClick={() => openPanel('ajustes')}>{t`Ver todos los ajustes`}</button>
      {Object.entries(FIELDS).map(([title, fields]) => {
        const common = fields.filter((f) => f.common)
        return common.length > 0 && <section className="stack" key={title}><h3>{tr(title)}</h3>{common.map((f) => <Control key={f.path} f={f} lists={lists} />)}{title === 'Voz' && <MicLevel />}</section>
      })}
      <button onClick={resetPanels}>{t`Recolocar los paneles`}</button>
      <h3>{t`Aplicaciones autorizadas`}</h3>
      <Programs />
      <button onClick={() => set({ setup: true })}>{t`Repetir la primera configuración`}</button>
      <button onClick={() => openPanel('acerca')}>{t`Acerca de JARVIS`}</button>
    </div>
  )
}

/** What the desktop application keeps, out of reach of the container and of any model. */
const NATIVE: [string, string, ReactNode][] = [
  ['Este ordenador', 'abrir iniciar sesion windows arranque', <Autostart key="a" />],
  ['Agentes', 'permitir modificar archivos carpeta de trabajo claude codex', <AgentPermissions key="b" />],
  ['Aplicaciones autorizadas', 'programas anadir quitar', <Programs key="c" />],
]

export function AllSettings() {
  const lists = useLists()
  const settings = useApp((s) => s.settings)
  const [query, setQuery] = useState('')
  const [onlyChanged, setOnlyChanged] = useState(false)
  const words = fold(query).split(/\s+/).filter(Boolean)
  const matches = (text: string) => words.every((w) => fold(text).includes(w))
  const changed = (f: Field) => JSON.stringify(at(settings, f.path)) !== JSON.stringify(at(defaults, f.path))
  const sections = Object.entries(FIELDS)
    .map(([title, fields]) => [title, fields.filter((f) => matches(`${tr(title)} ${tr(f.label)}`) && (!onlyChanged || changed(f)))] as const)
    .filter(([, fields]) => fields.length)
  const native = onlyChanged ? [] : NATIVE.filter(([title, extra]) => matches(`${tr(title)} ${title} ${extra}`))
  return (
    <div className="stack">
      <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t`Buscar un ajuste`} aria-label={t`Buscar un ajuste`} />
      <label className="check"><input type="checkbox" checked={onlyChanged} onChange={(e) => setOnlyChanged(e.target.checked)} />{t`Solo los que has cambiado`}</label>
      {!sections.length && !native.length && <p className="empty">{onlyChanged && !query ? t`Todo está como viene de fábrica.` : t`Ningún ajuste coincide.`}</p>}
      {sections.map(([title, fields]) => (
        <section className="stack" key={title}>
          <h3>{tr(title)}</h3>
          {fields.map((f) => (
            <div className="field" key={f.path}>
              <Control f={f} lists={lists} />
              {changed(f) && !['ai.model', 'ai.baseUrl'].includes(f.path) && <button className="quiet" onClick={() => change(f.path, at(defaults, f.path))} aria-label={t`Valor de fábrica: ${tr(f.label)}`}>{t`De fábrica`}</button>}
            </div>
          ))}
        </section>
      ))}
      {native.map(([title, , content]) => <section className="stack" key={title}><h3>{tr(title)}</h3>{content}</section>)}
      {!query && !onlyChanged && <>
        <p className="note">{t`Las claves se guardan en Conexiones e Inteligencia artificial; las rutinas, en su panel.`}</p>
        <Reset />
      </>}
    </div>
  )
}
