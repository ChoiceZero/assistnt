import { useState } from 'react'
import { t3Status } from '../../shared/host'
import { locale, t } from '../../shared/i18n'
import type { T3Thread, Turn } from '../../shared/types'
import { call, host } from '../bridge'
import { openThread } from '../jarvis'
import { openPanel } from '../panels'
import { useApp } from '../store'
import { attempt, useLoad } from './contents'

const when = (at: string | number) => new Date(at).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' })

function Talks() {
  const version = useApp((s) => s.threadsVersion)
  const keepAll = useApp((s) => s.settings.ai.keepThreads)
  const [query, setQuery] = useState('')
  const [list, , waiting] = useLoad(() => call('threads:list', query), [query, version])
  const [sure, setSure] = useState(0)
  const open = (id: number) => attempt(openThread(id).then(() => openPanel('conversacion')))
  return (
    <>
      <h3>{t`Conversaciones con JARVIS`}</h3>
      <div className="row">
        <input type="search" className="grow" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t`Buscar en las conversaciones`} aria-label={t`Buscar en las conversaciones`} maxLength={200} />
        <button onClick={() => open(0)}>{t`Conversación nueva`}</button>
      </div>
      <p className="note">{keepAll ? t`Las nuevas se guardan en este ordenador hasta que las borres.` : t`Se olvidan al volver a abrir JARVIS, menos las que marques para conservar.`}</p>
      {waiting}
      {list?.length === 0 && <p className="empty">{query ? t`Nada coincide con la búsqueda.` : t`Todavía no hay ninguna conversación.`}</p>}
      <ul className="windows">
        {list?.map((x) => (
          <li key={x.id}>
            <button className="grow" aria-pressed={x.current} title={when(x.at)} onClick={() => open(x.id)}>{x.title}</button>
            {sure === x.id
              ? <><button className="danger" onClick={() => (setSure(0), attempt(call('threads:remove', x.id)))}>{t`Borrar`}</button><button onClick={() => setSure(0)}>{t`No`}</button></>
              : <><label className="check"><input type="checkbox" checked={x.kept} onChange={(e) => attempt(call('threads:keep', x.id, e.target.checked))} aria-label={t`Conservar: ${x.title}`} />{t`Conservar`}</label>
                <button onClick={() => setSure(x.id)} aria-label={t`Borrar: ${x.title}`}>{t`Borrar`}</button></>}
          </li>
        ))}
      </ul>
    </>
  )
}

/** A text for T3 Code. It stays written until it has arrived. */
function Write({ label, send, button }: { label: string; send: (text: string) => Promise<unknown>; button: string }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <form className="stack" onSubmit={(e) => (e.preventDefault(), setBusy(true), attempt(send(text).then(() => setText((now) => (now === text ? '' : now))).finally(() => setBusy(false))))}>
      <label>{label}<textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} maxLength={8000} /></label>
      <div className="row"><button disabled={busy || !text.trim()}>{busy ? t`Espera...` : button}</button></div>
    </form>
  )
}

function T3Talk({ thread, back }: { thread: T3Thread; back: () => void }) {
  const [turns, load, waiting] = useLoad(async () => JSON.parse(await host.act('t3_show', { thread: thread.id })) as Turn[], [thread.id], 10_000)
  return (
    <>
      <div className="row"><b className="grow">{thread.title}</b><button onClick={back}>{t`Volver`}</button></div>
      <p className="note" role="status">{t3Status(thread)}</p>
      {waiting}
      <div className="chat">{turns?.map((m, i) => <p key={i} className={m.role === 'user' ? 'user' : 'jarvis'}>{m.content}</p>)}</div>
      <Write label={t`Mensaje para este hilo`} button={t`Enviar`} send={(message) => host.act('t3_send', { thread: thread.id, message }).then(load)} />
      {/^https:\/\/app\.t3\.codes\/threads\//.test(thread.link) && <button className="quiet" onClick={() => attempt(host.openLink(thread.link))}>{t`Abrir en T3 Code`}</button>}
    </>
  )
}

function T3() {
  const folder = useApp((s) => s.host?.config.workspace)
  const [list, load, waiting] = useLoad(async () => JSON.parse(await host.act('t3_list')) as T3Thread[], [folder], 10_000)
  const [open, setOpen] = useState('')
  const thread = list?.find((x) => x.id === open)
  if (thread) return <T3Talk key={open} thread={thread} back={() => setOpen('')} />
  return (
    <>
      {waiting}
      {list?.length === 0 && <p className="empty">{t`No hay hilos de T3 Code en la carpeta de trabajo de los agentes.`}</p>}
      <ul className="windows">
        {list?.map((x) => <li key={x.id}><button className="grow" title={when(x.at)} onClick={() => setOpen(x.id)}>{x.title}</button><span className="path">{t3Status(x)}</span></li>)}
      </ul>
      <Write label={t`Tarea para un hilo nuevo`} button={t`Empezar hilo`} send={(message) => host.act('t3_start', { message }).then(load)} />
      <p className="note">{t`Trabaja en la carpeta de los agentes, que se añade a T3 Code como proyecto. T3 Code aplica sus propios permisos: puede que cambie archivos sin preguntar.`}</p>
      <p className="path">{folder || t`Carpeta JARVIS de tu usuario`}</p>
    </>
  )
}

export function ThreadsPanel() {
  const installed = useApp((s) => s.host?.agents.some((a) => a.id === 't3' && a.installed))
  return (
    <div className="stack">
      <Talks />
      <h3>{t`Hilos de T3 Code`}</h3>
      {installed ? <T3 /> : <p className="note">{t`T3 Code reúne a Claude Code, Codex y otros agentes en hilos que puedes seguir desde aquí. No lo encuentro en este ordenador: está en t3.codes.`}</p>}
    </div>
  )
}
