import { useState } from 'react'
import { locale, t, tr } from '../../shared/i18n'
import { SPEECH, type LocalModel, type ModelKind } from '../../shared/models'
import { PROVIDERS } from '../../shared/providers'
import { call } from '../bridge'
import { fail, patch, refreshAi, refreshSpeech } from '../jarvis'
import { errorText, set, useApp } from '../store'
import { attempt, Meter, useLoad } from './contents'

const nameOf = (id: string) => (Object.hasOwn(SPEECH, id) ? tr(SPEECH[id].label) : id)
const size = (bytes: number) => (bytes < 1e9 ? `${Math.round(bytes / 1e6)} MB` : `${(bytes / 1e9).toLocaleString(locale(), { maximumFractionDigits: 1 })} GB`)

/** Starts a download. How it goes and how it ends arrive in events. */
export function download(model: string, channel: 'ai:pull' | 'speech:pull' = 'ai:pull'): void {
  set({ pull: { model, status: '', percent: 0 } })
  void call(channel, model).catch((e) => (set({ pull: null }), fail(errorText(e))))
}
export function Pulling() {
  const pull = useApp((s) => s.pull)
  return pull && <Meter label={`${nameOf(pull.model)}: ${pull.status || (pull.percent ? t`Descargando` : t`Conectando...`)}`} value={pull.percent / 100} text={`${pull.percent} %`} />
}

const use = ({ kind, provider, id }: LocalModel) => patch(
  kind === 'ia' ? { ai: { provider, model: { [provider!]: id } } } : kind === 'oido' ? { voice: { sttModel: id } } : { voice: { engine: 'piper', voice: id } })

function Row({ m, changed }: { m: LocalModel; changed: () => void }) {
  const busy = useApp((s) => !!s.pull)
  const [sure, setSure] = useState(false)
  const name = nameOf(m.id)
  const about = [m.kind === 'ia' && m.provider !== 'ollama' && PROVIDERS[m.provider!].label, m.bytes && size(m.bytes)].filter(Boolean).join(', ')
  return (
    <li className={m.active ? 'chosen' : ''}>
      <div className="grow">
        <b>{name}</b> <small>{about}</small>
        {m.onlyTalks && <small className="bad">{t`Solo conversa: no puede usar las funciones de JARVIS.`}</small>}
      </div>
      {sure ? <>
        <button className="danger" onClick={() => (setSure(false), attempt(call('models:remove', m.kind, m.id).then(() => Promise.all([refreshAi(), refreshSpeech()])).finally(changed)))}>{t`Borrar`}</button>
        <button onClick={() => setSure(false)}>{t`No`}</button>
      </> : m.active ? <span className="good">{t`En uso`}</span> : m.ready ? <>
        {m.removable && <button onClick={() => setSure(true)} aria-label={t`Borrar: ${name}`}>{t`Borrar`}</button>}
        <button onClick={() => attempt(use(m))} aria-label={t`Usar: ${name}`}>{t`Usar`}</button>
      </> : <button disabled={busy} onClick={() => download(m.id, m.kind === 'ia' ? 'ai:pull' : 'speech:pull')} aria-label={t`Descargar: ${name}`}>{t`Descargar`}</button>}
    </li>
  )
}

export function Models() {
  const ai = useApp((s) => s.settings.ai)
  const voice = useApp((s) => s.settings.voice)
  const busy = useApp((s) => !!s.pull)
  const [other, setOther] = useState('')
  const [list, load, waiting] = useLoad(() => call('models:list'), [ai.provider, ai.model, ai.baseUrl, voice.sttModel, voice.voice, voice.engine, busy])
  const group = (kind: ModelKind) => <ul className="models">{list?.filter((m) => m.kind === kind).map((m) => <Row key={`${m.provider}${m.id}`} m={m} changed={load} />)}</ul>
  return (
    <div className="stack">
      <Pulling />
      {waiting}
      {list && <>
        <h3>{t`Inteligencia`}</h3>
        <p className="note">{t`Los grandes entienden mejor, pero necesitan más memoria y tardan más en contestar.`}</p>
        {group('ia')}
        {list.some((m) => m.provider === 'ollama')
          ? <form className="row" onSubmit={(e) => (e.preventDefault(), download(other.trim()), setOther(''))}>
              <label className="grow">{t`Otro modelo de Ollama`}<input value={other} onChange={(e) => setOther(e.target.value)} placeholder="qwen2.5:14b" maxLength={200} /></label>
              <button disabled={busy || !other.trim()}>{t`Descargar`}</button>
            </form>
          : <p className="note">{t`Ollama no responde. Los modelos de LM Studio, llama.cpp y vLLM aparecen aquí cuando su servidor está en marcha.`}</p>}
        <h3>{t`Oído`}</h3>
        <p className="note">{t`Whisper convierte lo que dices en texto. Uno mayor falla menos, sobre todo si no hablas en español o en inglés, y tarda más.`}</p>
        {group('oido')}
        <h3>{t`Voz`}</h3>
        <p className="note">{t`Cada voz de Piper pronuncia bien solo su idioma. No hay ninguna en euskera ni en gallego.`}</p>
        {group('voz')}
      </>}
    </div>
  )
}
