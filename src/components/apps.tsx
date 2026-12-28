import { useState } from 'react'
import { t, texts } from '../../shared/i18n'
import { fold } from '../../shared/text'
import type { Programs } from '../../shared/types'
import { call, host } from '../bridge'
import { errorText, useApp } from '../store'
import { attempt, useLoad } from './contents'

const ACTIONS: Record<string, string> = texts({ buscar: 'Buscar', instalar: 'Instalar', actualizar: 'Poner al día', quitar: 'Quitar' })

export function AppsPanel() {
  const executing = useApp((s) => s.executing) // an order may install or remove one
  const [found, reload, waiting] = useLoad(() => host.act('apps_list').then((r) => JSON.parse(r) as Programs), [executing])
  const [filter, setFilter] = useState('')
  const [name, setName] = useState('')
  const [chosen, choose] = useState('')
  const [output, setOutput] = useState('')
  const [busy, setBusy] = useState(false)
  const [sure, setSure] = useState(false)
  const shown = found?.apps.filter((a) => fold(a).includes(fold(filter)))
  const sources = found?.sources ?? []
  const source = sources.includes(chosen) ? chosen : (sources[0] ?? '')
  const run = (action: string) => {
    setSure(false)
    setBusy(true)
    setOutput('')
    call('apps:manage', action, action === 'novedades' ? '' : name, source).then(setOutput, (e) => setOutput(errorText(e))).finally(() => (setBusy(false), reload()))
  }
  return (
    <div className="stack">
      <h3>{t`Instalar, actualizar o quitar`}</h3>
      {found && !source && <p className="note">{t`Para esto hace falta winget en Windows, o Flatpak o Snap en Linux.`}</p>}
      {source && <>
        <div className="row">
          <label className="grow">{t`Nombre o identificador`}<input value={name} onChange={(e) => (setName(e.target.value), setSure(false))} maxLength={200} /></label>
          {sources.length > 1 && <label>{t`Origen`}<select disabled={busy} value={source} onChange={(e) => (choose(e.target.value), setSure(false))}>{sources.map((s) => <option key={s}>{s}</option>)}</select></label>}
        </div>
        <div className="row">
          {sure ? <><span className="grow">{t`¿Quitar «${name}»?`}</span><button onClick={() => setSure(false)}>{t`No`}</button><button className="danger" onClick={() => run('quitar')}>{ACTIONS.quitar}</button></>
            : Object.keys(ACTIONS).map((a) => <button key={a} disabled={busy || !name.trim()} onClick={() => (a === 'quitar' ? setSure(true) : run(a))}>{ACTIONS[a]}</button>)}
          {busy ? <button onClick={() => attempt(host.cancelAgents())}>{t`Cancelar`}</button> : <button className="quiet" onClick={() => run('novedades')}>{t`Ver actualizaciones`}</button>}
        </div>
        {(busy || output) && <pre className="output" role="status">{busy ? t`Trabajando...` : output}</pre>}
        <p className="note">{t`Busca primero: para lo demás hace falta el identificador exacto. Al instalar un programa aceptas las condiciones de su autor.`}</p>
      </>}
      <h3>{t`Instalados`}</h3>
      <label>{t`Filtrar por nombre`}<input value={filter} onChange={(e) => setFilter(e.target.value)} /></label>
      {waiting}
      {shown?.length === 0 && <p className="empty">{t`No encuentro ningún programa instalado.`}</p>}
      <ul className="tools">{shown?.map((a) => <li key={a}>{a}<button className="quiet" aria-label={t`Abrir ${a}`} onClick={() => attempt(host.act('open_program', { name: a }))}>{t`Abrir`}</button></li>)}</ul>
    </div>
  )
}
