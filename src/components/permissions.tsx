import { useEffect, useState } from 'react'
import { t, texts } from '../../shared/i18n'
import { host } from '../bridge'
import { attempt, Facts } from './contents'

const STATES: Record<string, string> = texts({ granted: 'Permitido', prompt: 'Preguntará al usarlo', denied: 'Bloqueado', unknown: 'No se puede saber' })

/** Asked every time: the user can change it outside the application, even while it runs. */
function usePermission(name: string): string {
  const [state, setState] = useState('unknown')
  useEffect(() => {
    let status: PermissionStatus | undefined
    let gone = false
    const read = () => status && setState(status.state)
    void navigator.permissions.query({ name: name as PermissionName }).then((s) => {
      if (gone) return
      status = s
      s.addEventListener('change', read)
      read()
    }, () => {}) // not every system answers
    return () => {
      gone = true
      status?.removeEventListener('change', read)
    }
  }, [name])
  return state
}

export function Permissions() {
  const mic = usePermission('microphone')
  const camera = usePermission('camera')
  const windows = navigator.userAgent.includes('Windows')
  const again = async () => {
    await host.askAgain()
    setTimeout(() => location.reload(), 500) // it forgets them in the background
  }
  return (
    <>
      <h3>{t`Permisos del sistema`}</h3>
      <Facts rows={[
        [t`Micrófono`, <>{STATES[mic]}<p className="note">{t`Para oír las órdenes.`}</p></>],
        [t`Cámara`, <>{STATES[camera]}<p className="note">{t`Para los gestos con la mano. Solo mientras la enciendas.`}</p></>],
      ]} />
      {(mic === 'denied' || camera === 'denied') && <>
        <p className="warning">{t`Sin ese permiso, el resto de JARVIS funciona igual. Si lo bloqueaste sin querer, puede volver a preguntarte.`}</p>
        <button onClick={() => attempt(again())}>{t`Volver a preguntar`}</button>
      </>}
      {windows && <div className="row">
        <button onClick={() => attempt(host.openLink('ms-settings:privacy-microphone'))}>{t`Micrófono en Windows`}</button>
        <button onClick={() => attempt(host.openLink('ms-settings:privacy-webcam'))}>{t`Cámara en Windows`}</button>
      </div>}
      {!windows && <p className="note">{t`Para escribir en otras ventanas con Wayland, el escritorio pide además su propio permiso, una vez cada vez que abres JARVIS.`}</p>}
      <p className="note">{t`JARVIS no pide más permisos al sistema. Lo que puede hacer en tu ordenador se decide en Supervisión.`}</p>
    </>
  )
}
