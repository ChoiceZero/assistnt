import { useEffect, useState } from 'react'
import { defaults, RANGES } from '../../shared/settings'
import type { DeepPartial, Settings as Values } from '../../shared/types'
import { call, host } from '../bridge'
import { patch, refreshHost } from '../jarvis'
import { resetPanels } from '../panels'
import { live, useApp } from '../store'
import { attempt, Facts } from './contents'

const at = (o: object, path: string) => path.split('.').reduce<unknown>((v, k) => (v as Record<string, unknown>)[k], o)
const change = (path: string, value: unknown) =>
  void patch(path.split('.').reduceRight<unknown>((v, k) => ({ [k]: v }), value) as DeepPartial<Values>)

function Range({ path, label, unit = '', step = 0.05 }: { path: string; label: string; unit?: string; step?: number }) {
  const value = useApp((s) => at(s.settings, path) as number)
  const [min, max] = RANGES[path]
  return (
    <label className="range">{label}<output>{Number(value.toFixed(2)).toLocaleString('es-ES')}{unit}</output>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => change(path, Number(e.target.value))} />
    </label>
  )
}
function Toggle({ path, label }: { path: string; label: string }) {
  const value = useApp((s) => at(s.settings, path) as boolean)
  return <label className="check"><input type="checkbox" checked={value} onChange={(e) => change(path, e.target.checked)} />{label}</label>
}
function Text({ path, label, placeholder }: { path: string; label: string; placeholder?: string }) {
  const value = useApp((s) => at(s.settings, path) as string)
  return <label>{label}<input key={value} defaultValue={value} placeholder={placeholder} onBlur={(e) => e.target.value.trim() !== value && change(path, e.target.value.trim())} /></label>
}
function Choice({ path, label, options }: { path: string; label: string; options: [string, string][] }) {
  const value = useApp((s) => String(at(s.settings, path)))
  return (
    <label>{label}
      <select value={value} onChange={(e) => change(path, typeof at(defaults, path) === 'number' ? Number(e.target.value) : e.target.value)}>
        {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
      </select>
    </label>
  )
}

function useDevices(kind: MediaDeviceKind): [string, string][] {
  const [list, setList] = useState<MediaDeviceInfo[]>([])
  useEffect(() => {
    const load = () => void navigator.mediaDevices.enumerateDevices().then(setList)
    load()
    navigator.mediaDevices.addEventListener('devicechange', load)
    return () => navigator.mediaDevices.removeEventListener('devicechange', load)
  }, [])
  return [['', 'El predeterminado de Windows'], ...list.filter((d) => d.kind === kind && d.deviceId && d.deviceId !== 'default').map((d, i): [string, string] => [d.deviceId, d.label || `Dispositivo ${i + 1}`])]
}

function MicLevel() {
  const [level, setLevel] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => setLevel(live.level), 100)
    return () => clearInterval(timer)
  }, [])
  return <div className="meter"><span>Nivel del micrófono</span><progress max={1} value={level} aria-label="Nivel del micrófono" /></div>
}

export function Settings() {
  const speech = useApp((s) => s.speech)
  const apps = useApp((s) => s.host?.config.apps)
  const mics = useDevices('audioinput')
  const cameras = useDevices('videoinput')
  const [app, setApp] = useState('')
  const [sure, setSure] = useState(false)
  const names = (files: string[] = []): [string, string][] => files.map((f) => [f, f.replace(/^ggml-|\.(bin|onnx)$/g, '')])
  return (
    <div className="stack">
      <Text path="userName" label="Cómo quieres que te llame" />

      <h3>Voz</h3>
      <Toggle path="voice.micEnabled" label="Micrófono encendido" />
      <Toggle path="voice.wakeEnabled" label="Responder al oír la palabra de activación" />
      <Text path="voice.wakeWord" label="Palabra de activación" />
      <Choice path="voice.micId" label="Micrófono" options={mics} />
      <MicLevel />
      <Range path="voice.sensitivity" label="Sensibilidad" />
      <Range path="voice.silenceMs" label="Silencio que termina una frase" unit=" ms" step={50} />
      <Range path="voice.awaitMs" label="Espera tras la palabra de activación" unit=" ms" step={500} />
      <Choice path="voice.language" label="Idioma que hablas" options={[['es', 'Español'], ['ca', 'Catalán'], ['gl', 'Gallego'], ['eu', 'Euskera'], ['en', 'Inglés'], ['auto', 'Detectar']]} />
      <Choice path="voice.sttModel" label="Modelo de Whisper" options={names(speech?.models)} />
      <Choice path="voice.voice" label="Voz de JARVIS" options={names(speech?.voices)} />
      <Range path="voice.rate" label="Velocidad" />
      <Range path="voice.volume" label="Volumen" />

      <h3>Inteligencia artificial</h3>
      <Range path="ai.temperature" label="Temperatura (motores locales)" />
      <Choice path="ai.contextTokens" label="Contexto" options={[4096, 8192, 16384, 32768, 65536, 131072].map((n) => [String(n), `${n.toLocaleString('es-ES')} tokens`])} />
      <Text path="ai.headroomUrl" label="Compresión con Headroom (opcional)" placeholder="http://localhost:8787" />

      <h3>Cámara</h3>
      <Toggle path="camera.voiceControl" label="Permitir encenderla y apagarla con órdenes" />
      <Choice path="camera.deviceId" label="Dispositivo" options={cameras} />
      <Choice path="camera.width" label="Resolución" options={[['640', '640 × 480'], ['1280', '1280 × 720'], ['1920', '1920 × 1080']]} />
      <Choice path="camera.fps" label="Fotogramas por segundo" options={[['15', '15'], ['30', '30'], ['60', '60']]} />
      <p className="note">Los cambios se aplican al volver a encenderla.</p>

      <h3>Gestos</h3>
      <Range path="gestures.confidence" label="Confianza mínima" />
      <Range path="gestures.pinchOn" label="Apertura que cuenta como pinza" step={0.01} />
      <Range path="gestures.smoothing" label="Suavizado" />
      <Range path="gestures.dwellMs" label="Tiempo de validación" unit=" ms" step={50} />
      <Range path="gestures.cooldownMs" label="Pausa entre gestos" unit=" ms" step={50} />
      <Range path="gestures.moveSpeed" label="Velocidad mínima para desplazar" step={0.1} />

      <h3>Interfaz</h3>
      <Choice path="ui.theme" label="Tema" options={[['electrico', 'Azul eléctrico'], ['cian', 'Cian'], ['hielo', 'Hielo']]} />
      <Range path="ui.brightness" label="Brillo" />
      <Range path="ui.opacity" label="Opacidad de los paneles" />
      <Range path="ui.motion" label="Intensidad de las animaciones" />
      <Range path="ui.scale" label="Escala" />
      <button onClick={resetPanels}>Recolocar los paneles</button>

      <h3>Aplicaciones autorizadas</h3>
      <form className="row" onSubmit={(e) => (e.preventDefault(), attempt(host.addApp(app).then(() => setApp('')).then(refreshHost)))}>
        <label className="grow">Nombre<input value={app} onChange={(e) => setApp(e.target.value)} placeholder="spotify" maxLength={60} /></label>
        <button disabled={!app.trim()}>Elegir programa</button>
      </form>
      <ul className="tools">{apps?.map((a) => <li key={a}>{a}<button className="quiet" onClick={() => attempt(host.removeApp(a).then(refreshHost))}>Quitar</button></li>)}</ul>

      {sure
        ? <div className="row"><span className="grow">¿Volver a los ajustes de fábrica?</span><button onClick={() => setSure(false)}>No</button><button className="danger" onClick={() => (setSure(false), attempt(call('settings:reset').then(resetPanels)))}>Restablecer</button></div>
        : <button className="quiet" onClick={() => setSure(true)}>Restablecer ajustes</button>}

      <h3>Acerca de</h3>
      <Facts rows={[['Autor', 'ChoiceZero'], ['Colabora', 'markel2547 (github.com/markel2547)']]} />
    </div>
  )
}
