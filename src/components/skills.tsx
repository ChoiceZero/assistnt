import { useRef, useState } from 'react'
import { t, texts } from '../../shared/i18n'
import { LIMITS, parseSkill, type Skill } from '../../shared/skills'
import { call } from '../bridge'
import { errorText, useApp } from '../store'
import { attempt, useLoad } from './contents'

const EMPTY: Skill = { name: '', description: '', body: '', enabled: true }

function Editor({ old, skill, done }: { old: string; skill: Skill; done: () => void }) {
  const [s, setS] = useState(skill)
  return (
    <form className="stack" onSubmit={(e) => (e.preventDefault(), attempt(call('skills:save', old, s).then(done)))}>
      <label>{t`Nombre`}<input value={s.name} onChange={(e) => setS({ ...s, name: e.target.value })} placeholder={t`resumen-semanal`} maxLength={LIMITS.name} required /></label>
      <label>{t`Qué hace y cuándo usarla`}<textarea rows={2} value={s.description} onChange={(e) => setS({ ...s, description: e.target.value })} placeholder={t`Resume la semana. Úsala cuando pida un resumen de mis tareas.`} maxLength={LIMITS.description} required /></label>
      <label>{t`Instrucciones`}<textarea rows={10} value={s.body} onChange={(e) => setS({ ...s, body: e.target.value })} placeholder={t`Consulta mis tareas y mis recuerdos. Responde en tres frases: lo hecho, lo pendiente y lo urgente.`} maxLength={LIMITS.body} required /></label>
      <div className="row"><button>{t`Guardar`}</button><button type="button" className="quiet" onClick={done}>{t`Cancelar`}</button></div>
    </form>
  )
}

function Row({ s, edit }: { s: Skill; edit: () => void }) {
  const [sure, setSure] = useState(false)
  return (
    <li>
      <label className="check"><input type="checkbox" checked={s.enabled} onChange={(e) => attempt(call('skills:save', s.name, { ...s, enabled: e.target.checked }))} aria-label={t`Activa: ${s.name}`} /><b>/{s.name}</b></label>
      <p>{s.description}</p>
      <div className="row">
        {sure ? <><span className="grow">{t`¿Borrar esta habilidad?`}</span><button onClick={() => setSure(false)}>{t`No`}</button><button className="danger" onClick={() => attempt(call('skills:remove', s.name))}>{t`Borrar`}</button></>
          : <><button onClick={edit}>{t`Editar`}</button><button className="quiet" onClick={() => setSure(true)}>{t`Borrar`}</button></>}
      </div>
    </li>
  )
}

const KINDS: Record<string, string> = texts({ plugin: 'Plugins', habilidad: 'Habilidades del agente' })
const ACTIONS: Record<string, string> = texts({ buscar: 'Buscar', instalar: 'Instalar', activar: 'Activar', desactivar: 'Desactivar', quitar: 'Quitar', origen: 'Añadir origen' })

function Plugins() {
  const agents = useApp((s) => s.host)?.agents.filter((a) => a.installed && a.extend.length)
  const [chosen, choose] = useState('')
  const [wanted, want] = useState('plugin')
  const [name, setName] = useState('')
  const [output, setOutput] = useState('')
  const [busy, setBusy] = useState(false)
  const agent = agents?.find((a) => a.id === chosen) ?? agents?.[0]
  if (!agent) return <p className="note">{t`Aquí aparecen los plugins de Claude Code, Codex, OpenCode, Gemini CLI, GitHub Copilot CLI, Hermes y OpenClaw, si tienes alguno instalado.`}</p>
  const kinds = [...new Set(agent.extend.map((x) => x.split(' ')[0]))]
  const kind = kinds.includes(wanted) ? wanted : kinds[0]
  const run = (action: string) => {
    setBusy(true)
    setOutput('')
    call('agents:extend', agent.id, kind, action, action === 'listar' ? '' : name).then(setOutput, (e) => setOutput(errorText(e))).finally(() => setBusy(false))
  }
  return (
    <>
      <div className="row">
        <label className="grow">{t`Agente`}<select disabled={busy} value={agent.id} onChange={(e) => (choose(e.target.value), setOutput(''))}>{agents!.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}</select></label>
        {kinds.length > 1 && <label className="grow">{t`Tipo`}<select disabled={busy} value={kind} onChange={(e) => (want(e.target.value), setOutput(''))}>{kinds.map((k) => <option key={k} value={k}>{KINDS[k]}</option>)}</select></label>}
      </div>
      <button disabled={busy} onClick={() => run('listar')}>{t`Ver los instalados`}</button>
      <label>{t`Nombre, o dirección del origen`}<input value={name} onChange={(e) => setName(e.target.value)} placeholder="plugin@origen" maxLength={200} /></label>
      <div className="row">
        {Object.keys(ACTIONS).filter((a) => agent.extend.includes(`${kind} ${a}`)).map((a) => <button key={a} disabled={busy || !name.trim()} onClick={() => run(a)}>{ACTIONS[a]}</button>)}
      </div>
      {(busy || output) && <pre className="output" role="status">{busy ? t`Trabajando...` : output}</pre>}
      <p className="warning">{t`Un plugin es código de otra persona que funciona con tus permisos. Instala solo los de un origen del que te fíes.`}</p>
    </>
  )
}

export function SkillsPanel() {
  const version = useApp((s) => s.skillsVersion)
  const [list, , waiting] = useLoad(() => call('skills:list'), [version])
  const [editing, setEditing] = useState<{ old: string; skill: Skill } | null>(null)
  const input = useRef<HTMLInputElement>(null)
  if (editing) return <Editor {...editing} done={() => setEditing(null)} />
  const read = async (file: File) => {
    if (file.size > 100_000) throw new Error(t`El archivo es demasiado grande.`)
    setEditing({ old: '', skill: parseSkill(await file.text()) }) // on screen before it is saved
  }
  return (
    <div className="stack">
      <p className="note">{t`Una habilidad son instrucciones para un tipo de tarea. La IA la usa cuando encaja con lo que pides, o cuando escribes «/» y su nombre.`}</p>
      <div className="row">
        <button onClick={() => setEditing({ old: '', skill: EMPTY })}>{t`Nueva habilidad`}</button>
        <button onClick={() => input.current!.click()}>{t`Abrir un SKILL.md`}</button>
        <input ref={input} type="file" accept=".md,text/markdown" hidden onChange={(e) => {
          const chosen = e.target.files?.[0]
          e.target.value = '' // so that the same file can be chosen again
          if (chosen) attempt(read(chosen))
        }} />
      </div>
      {waiting}
      {list?.length === 0 && <p className="empty">{t`Todavía no hay ninguna. También puedes pedirme que guarde una.`}</p>}
      <ul className="routines">{list?.map((s) => <Row key={s.name} s={s} edit={() => setEditing({ old: s.name, skill: s })} />)}</ul>
      <h3>{t`Plugins de los agentes`}</h3>
      <Plugins />
    </div>
  )
}
