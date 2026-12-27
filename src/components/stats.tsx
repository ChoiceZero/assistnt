import { useState } from 'react'
import { locale, t } from '../../shared/i18n'
import type { Stats as Data } from '../../shared/types'
import { call } from '../bridge'
import { useApp } from '../store'
import { Facts, useLoad } from './contents'

const day = (d: string, options: Intl.DateTimeFormatOptions) => new Date(`${d}T12:00`).toLocaleDateString(locale(), options)

/** One bar per day. The number of the day under the pointer, or of the last one, is written above. */
function Bars({ orders }: { orders: Data['orders'] }) {
  const [over, setOver] = useState(orders.length - 1)
  const top = Math.max(...orders.map((o) => o.count))
  const chosen = orders[over]
  return (
    <figure className="bars">
      <figcaption>{t`Órdenes por día`}<output>{day(chosen.day, { weekday: 'long', day: 'numeric', month: 'long' })}: <b>{chosen.count.toLocaleString(locale())}</b></output></figcaption>
      <div className="plot" aria-hidden="true" onPointerLeave={() => setOver(orders.length - 1)}>
        {orders.map((o, i) => <span key={o.day} className={i === over ? 'over' : ''} onPointerEnter={() => setOver(i)}><i style={{ height: `${(o.count / top) * 100}%` }} /></span>)}
      </div>
      <div className="ends" aria-hidden="true"><span>{day(orders[0].day, { day: 'numeric', month: 'short' })}</span><span>{t`Hoy`}</span></div>
      <table className="sr">
        <caption>{t`Órdenes por día`}</caption>
        <tbody>{orders.map((o) => <tr key={o.day}><th scope="row">{day(o.day, { day: 'numeric', month: 'long' })}</th><td>{o.count}</td></tr>)}</tbody>
      </table>
    </figure>
  )
}

/** About the user's own use, counted from what is stored on this computer. */
export function Stats() {
  const changes = useApp((s) => `${s.memoryVersion} ${s.routinesVersion} ${s.messages.at(-1)?.id}`)
  const [stats, , waiting] = useLoad(() => call('stats:get'), [changes])
  if (!stats) return waiting
  const { memories, tasks, tasksDone, routines, orders, actions, actionsOk } = stats
  return (
    <>
      <h3>{t`Estadísticas`}</h3>
      <Facts rows={[
        [t`Recuerdos`, memories.toLocaleString(locale())],
        [t`Tareas`, tasks ? t`${tasksDone} hechas, ${tasks - tasksDone} pendientes` : t`Ninguna`],
        [t`Rutinas`, routines],
        [t`Acciones`, actions ? t`${Math.floor((100 * actionsOk) / actions)} % sin fallos, de las últimas ${actions}` : t`Todavía ninguna`],
      ]} />
      {orders.some((o) => o.count) ? <Bars orders={orders} /> : <p className="empty">{t`Aquí verás cuántas órdenes das cada día. Se cuenta desde ahora.`}</p>}
      <p className="note">{t`Se calcula en tu ordenador y no se envía. De las órdenes solo se guarda cuántas hubo cada día.`}</p>
    </>
  )
}
