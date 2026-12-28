import { useId, useState, type InputHTMLAttributes, type KeyboardEvent } from 'react'
import { t } from '../../shared/i18n'
import { MORE, SLASH, type SlashName } from '../../shared/slash'
import { fold } from '../../shared/text'
import { call } from '../bridge'
import { useApp } from '../store'
import { useLoad } from './contents'

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & { value: string; change: (text: string) => void; send: (text: string) => void }

/** Where one writes to JARVIS. After a «/» it shows the orders and the skills, to choose with the arrows or with a click. */
export function Ask({ value, change, send, ...rest }: Props) {
  const list = useId()
  const version = useApp((s) => s.skillsVersion)
  const [skills] = useLoad(() => call('skills:list'), [version])
  const [at, setAt] = useState(0)
  const [closed, setClosed] = useState(false)
  const typed = closed ? null : /^\/([^\s/]*)$/.exec(value)?.[1]
  const all = [
    ...(Object.keys(SLASH) as SlashName[]).map((name) => ({ name: name as string, label: SLASH[name], more: MORE.has(name) })),
    ...(skills ?? []).filter((s) => s.enabled).map((s) => ({ name: s.name, label: s.description, more: true })),
  ]
  const found = typed === null || typed === undefined ? [] : all.filter((o) => o.name.includes(fold(typed))).sort((a, b) => Number(b.name.startsWith(fold(typed))) - Number(a.name.startsWith(fold(typed))))
  const chosen = Math.min(at, found.length - 1)
  const write = (text: string) => (change(text), setAt(0), setClosed(false))
  const pick = (i: number, run: boolean) => (found[i].more || !run ? write(`/${found[i].name} `) : send(`/${found[i].name}`))
  const keys = (e: KeyboardEvent) => {
    if (!found.length || e.nativeEvent.isComposing) return
    if (e.key === 'ArrowDown') setAt((chosen + 1) % found.length)
    else if (e.key === 'ArrowUp') setAt((chosen + found.length - 1) % found.length)
    else if (e.key === 'Enter') pick(chosen, true)
    else if (e.key === 'Tab' && !e.shiftKey) pick(chosen, false)
    else if (e.key === 'Escape') setClosed(true)
    else return
    e.preventDefault()
  }
  return (
    <>
      <input {...rest} value={value} onChange={(e) => write(e.target.value)} onKeyDown={keys} onBlur={() => setClosed(true)} onFocus={() => setClosed(false)} maxLength={8000} autoComplete="off"
        role="combobox" aria-autocomplete="list" aria-expanded={!!found.length} aria-controls={list} aria-activedescendant={found.length ? `${list}-${chosen}` : undefined} />
      {!!found.length && (
        <ul className="slash" role="listbox" id={list} aria-label={t`Órdenes y habilidades`}>
          {found.map((o, i) => (
            <li key={o.name} id={`${list}-${i}`} role="option" aria-selected={i === chosen} ref={i === chosen ? (el) => el?.scrollIntoView({ block: 'nearest' }) : undefined}
              onMouseDown={(e) => e.preventDefault() /* or the field loses the focus and the list closes */} onClick={() => pick(i, true)}>
              <b>/{o.name}</b><span>{o.label}</span>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
