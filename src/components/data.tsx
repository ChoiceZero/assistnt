import { useRef, useState } from 'react'
import privacy from '../../PRIVACY.md?raw'
import { t } from '../../shared/i18n'
import { call, host } from '../bridge'
import { attempt } from './contents'
import { Doc } from './doc'
import { Permissions } from './permissions'
import { Stats } from './stats'

const save = async () => host.saveExport(`jarvis-${new Date().toISOString().slice(0, 10)}.json`, await call('data:export'))

function Backup() {
  const input = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<{ name: string; text: string } | null>(null)
  const [done, setDone] = useState('')
  const load = async (replace: boolean) => {
    const { memories, routines, skills, threads } = await call('data:import', file!.text, replace)
    setFile(null)
    setDone(t`Importados ${memories} recuerdos, ${routines} rutinas, ${skills} habilidades y ${threads} conversaciones.`)
  }
  const read = async (chosen: File) => {
    if (chosen.size > 60_000_000) throw new Error(t`El archivo es demasiado grande.`)
    setFile({ name: chosen.name, text: await chosen.text() })
  }
  return (
    <>
      <h3>{t`Copia de tus datos`}</h3>
      <p className="note">{t`Guarda en un archivo tus recuerdos, rutinas, habilidades, ajustes y conversaciones conservadas. No incluye las claves, el historial de acciones ni los programas autorizados.`}</p>
      <div className="row">
        <button onClick={() => (setDone(''), attempt(save().then((saved) => saved && setDone(t`Copia guardada.`))))}>{t`Exportar`}</button>
        <button onClick={() => (setDone(''), input.current!.click())}>{t`Importar`}</button>
        <input ref={input} type="file" accept=".json,application/json" hidden onChange={(e) => {
          const chosen = e.target.files?.[0]
          e.target.value = '' // so that the same file can be chosen again
          if (chosen) attempt(read(chosen))
        }} />
      </div>
      {file && (
        <div className="stack" role="group" aria-label={t`Importar`}>
          <p className="warning">{t`Importa solo archivos tuyos: las rutinas y las habilidades pueden dar órdenes, y los ajustes, elegir a qué motor de IA va lo que dices. La supervisión no cambia.`}</p>
          <p>{file.name}</p>
          <button onClick={() => attempt(load(false))}>{t`Añadir recuerdos, rutinas, habilidades y conversaciones a los que tengo`}</button>
          <button className="danger" onClick={() => attempt(load(true))}>{t`Sustituir recuerdos, rutinas, habilidades y ajustes, y añadir conversaciones`}</button>
          <button className="quiet" onClick={() => setFile(null)}>{t`Cancelar`}</button>
        </div>
      )}
      {done && <p className="good" role="status">{done}</p>}
    </>
  )
}

function Erase() {
  const [sure, setSure] = useState(false)
  const erase = async () => {
    await call('data:clear')
    await host.cancelAgents() // or what it was installing would go on. Once cleared, nobody is left to ask for more
    await host.clear()
    localStorage.clear()
    location.reload()
  }
  return (
    <>
      <h3>{t`Borrar mis datos`}</h3>
      {sure ? <>
        <p className="warning">{t`Se borran para siempre los recuerdos, las tareas, las rutinas, las habilidades, las conversaciones, los ajustes, el historial, las claves y los programas autorizados. JARVIS vuelve a empezar como el primer día. No se borran los modelos de IA, ni los archivos, carpetas e imágenes que haya creado, ni las copias que hayas exportado.`}</p>
        <div className="row">
          <button onClick={() => setSure(false)} autoFocus>{t`No`}</button>
          <button onClick={() => attempt(save())}>{t`Exportar antes`}</button>
          <button className="danger" onClick={() => attempt(erase())}>{t`Borrar todo`}</button>
        </div>
      </> : <button className="quiet" onClick={() => setSure(true)}>{t`Borrar todos mis datos`}</button>}
    </>
  )
}

export function Data() {
  return (
    <div className="stack">
      <Stats />
      <Permissions />
      <Backup />
      <Erase />
      <h3>{t`Privacidad`}</h3>
      <Doc text={privacy} />
    </div>
  )
}
