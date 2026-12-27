import { Fragment, type ReactNode } from 'react'
import { tr } from '../../shared/i18n'
import { blocks, type Block } from '../../shared/doc'

const Line = ({ text }: { text: string }) => tr(text).split(/\*\*(.+?)\*\*|`(.+?)`/).map((part, i) => part && (i % 3 === 1 ? <b key={i}>{part}</b> : i % 3 === 2 ? <code key={i}>{part}</code> : <Fragment key={i}>{part}</Fragment>))

function Body({ list }: { list: Block[] }) {
  const out: ReactNode[] = []
  for (let i = 0; i < list.length; i++) {
    const { kind, text } = list[i]
    if (kind === 'text') {
      out.push(<p key={i}><Line text={text} /></p>)
      continue
    }
    const from = i
    while (list[i + 1]?.kind === kind) i++
    const items = list.slice(from, i + 1).map((b) => <li key={b.text}><Line text={b.text} /></li>)
    out.push(kind === 'step' ? <ol className="plain" key={from}>{items}</ol> : <ul className="plain" key={from}>{items}</ul>)
  }
  return out
}

/** One of our own documents. Every section opens on its own, so a long one can be looked through. */
export function Doc({ text }: { text: string }) {
  const all = blocks(text).filter((b) => b.kind !== 'title')
  const starts = all.flatMap((b, i) => (b.kind === 'section' ? [i] : []))
  return (
    <>
      <Body list={all.slice(0, starts[0] ?? all.length)} />
      {starts.map((from, i) => (
        <details key={all[from].text} className="doc">
          <summary>{tr(all[from].text)}</summary>
          <Body list={all.slice(from + 1, starts[i + 1])} />
        </details>
      ))}
    </>
  )
}
