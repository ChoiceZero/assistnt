import { Component, useRef, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { t } from '../../shared/i18n'
import { PANELS, type PanelId } from '../../shared/types'
import { activePanel, closePanel, focusPanel, movePanel, resizePanel, stageWidth } from '../panels'
import { ReportBug } from './about'
import { report } from '../jarvis'
import { get, useApp } from '../store'

/** A broken panel shows its own error instead of taking the whole assistant down. */
class Guard extends Component<{ children: ReactNode }, { error?: Error }> {
  state: { error?: Error } = {}
  static getDerivedStateFromError = (error: Error) => ({ error })
  componentDidCatch(error: Error) {
    report('Panel', error)
  }
  render() {
    if (!this.state.error) return this.props.children
    return <div className="stack"><p className="bad">{t`Este panel ha fallado. El detalle está en el registro.`}</p><button onClick={() => this.setState({ error: undefined })}>{t`Volver a cargarlo`}</button><ReportBug /></div>
  }
}

/** A floating window. Mouse, keyboard and hands all end up in the same functions of panels.ts. */
export function Panel({ id, children }: { id: PanelId; children: ReactNode }) {
  const layout = useApp((s) => s.panels[id])
  const active = useApp(() => activePanel() === id)
  const z = useApp((s) => s.order.indexOf(id))
  const scale = useApp((s) => s.settings.ui.scale)
  // Inside the window however small it gets, without forgetting where it was. The heights are the ones in the styles.
  const [half, tall] = [`min(${(layout.w * scale) / 2}px, 50%)`, `min(${(layout.h * scale) / 2}px, 50vh - 70px)`]
  const from = useRef<{ x: number; y: number } | null>(null)

  const drag = (step: (dx: number, dy: number) => void) => ({
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if ((e.target as Element).closest('.close')) return
      e.currentTarget.setPointerCapture(e.pointerId)
      from.current = { x: e.clientX, y: e.clientY }
    },
    onPointerMove: (e: PointerEvent) => {
      if (!from.current) return
      step(e.clientX - from.current.x, e.clientY - from.current.y)
      from.current = { x: e.clientX, y: e.clientY }
    },
    onPointerUp: () => (from.current = null),
    onPointerCancel: () => (from.current = null),
  })
  const resize = (dw: number, dh: number) => {
    const { w, h } = get().panels[id]
    const { scale } = get().settings.ui
    resizePanel(id, w + dw / scale, h + dh / scale)
  }
  const arrows = (step: (x: number, y: number) => void) => (e: KeyboardEvent) => {
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]
    if (!d || e.target !== e.currentTarget) return
    e.preventDefault()
    step(d[0], d[1])
  }

  return (
    <section
      data-panel={id} className={`panel ${active ? 'active' : ''}`} aria-label={PANELS[id]} onPointerDown={() => focusPanel(id)} onFocusCapture={() => focusPanel(id)}
      style={{ left: `clamp(${half}, ${layout.x * 100}%, 100% - ${half})`, top: `max(65px + ${tall}, ${layout.y * 100}%)`, width: layout.w, height: layout.h, zIndex: z + 1, '--turn': `${(0.5 - layout.x) * 14}deg` } as CSSProperties}
    >
      <header tabIndex={0} aria-label={t`Mover ${PANELS[id]} con las flechas`} onKeyDown={arrows((x, y) => movePanel(id, x * 0.02, y * 0.02))}
        {...drag((dx, dy) => movePanel(id, dx / stageWidth(), dy / innerHeight))}>
        <h2>{PANELS[id]}</h2>
        <button className="close" onClick={() => closePanel(id)} aria-label={t`Cerrar ${PANELS[id]}`}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
      </header>
      <div className="content"><Guard>{children}</Guard></div>
      <span className="grip" role="separator" tabIndex={0} aria-label={t`Cambiar el tamaño de ${PANELS[id]} con las flechas`} onKeyDown={arrows((x, y) => resize(x * 20, y * 20))} {...drag((dx, dy) => resize(dx * 2, dy * 2))} />
    </section>
  )
}
