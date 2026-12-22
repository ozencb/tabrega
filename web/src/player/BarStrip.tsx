import { useEffect, useEffectEvent, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { barRange, type BarRange } from './loop.ts'
import { HOLD_MS, TAP_SLOP } from './score-player.ts'

interface Props {
  bars: number
  current: number
  loop: BarRange | null
  disabled: boolean
  onJump(bar: number): void
  onLoop(range: BarRange): void
}

interface Drag {
  start: number
  end: number
  x: number
  y: number
  selecting: boolean
  hold: number
}

const barAt = (x: number, y: number): number | null => {
  const bar = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-bar]')?.dataset.bar
  return bar === undefined ? null : Number(bar)
}

/** The whole song, one cell for each bar. Click to jump, drag to loop. With touch, dragging scrolls, so hold first. */
export function BarStrip({ bars, current, loop, disabled, onJump, onLoop }: Props) {
  const strip = useRef<HTMLDivElement>(null)
  const drag = useRef<Drag | null>(null)
  const [preview, setPreview] = useState<BarRange | null>(null)
  const range = preview ?? loop

  const reset = () => {
    clearTimeout(drag.current?.hold)
    drag.current = null
    setPreview(null)
  }

  function down(event: ReactPointerEvent) {
    const bar = barAt(event.clientX, event.clientY)
    if (disabled || event.button !== 0 || bar === null) return
    const next: Drag = { start: bar, end: bar, x: event.clientX, y: event.clientY, selecting: false, hold: 0 }
    drag.current = next
    if (event.pointerType !== 'touch') return
    next.hold = window.setTimeout(() => {
      next.selecting = true
      setPreview(barRange(bar, bar))
      navigator.vibrate?.(10)
    }, HOLD_MS)
  }

  const move = useEffectEvent((event: PointerEvent) => {
    const now = drag.current
    if (!now) return
    if (!now.selecting) {
      if (Math.hypot(event.clientX - now.x, event.clientY - now.y) <= TAP_SLOP) return
      if (event.pointerType === 'touch') return reset()
      now.selecting = true
    }
    now.end = barAt(event.clientX, event.clientY) ?? now.end
    setPreview(barRange(now.start, now.end))
  })
  const up = useEffectEvent((event: PointerEvent) => {
    const now = drag.current
    if (!now) return
    reset()
    if (now.selecting && (event.pointerType === 'touch' || now.start !== now.end)) onLoop(barRange(now.start, now.end))
    else onJump(now.start)
  })

  useEffect(() => {
    const element = strip.current!
    const moved = (event: PointerEvent) => move(event)
    const released = (event: PointerEvent) => up(event)
    // Scrolling must stay possible until the hold is recognized, and stop after it.
    const touched = (event: TouchEvent) => drag.current?.selecting && event.preventDefault()
    element.addEventListener('touchmove', touched, { passive: false })
    addEventListener('pointermove', moved)
    addEventListener('pointerup', released)
    addEventListener('pointercancel', reset)
    return () => {
      clearTimeout(drag.current?.hold)
      element.removeEventListener('touchmove', touched)
      removeEventListener('pointermove', moved)
      removeEventListener('pointerup', released)
      removeEventListener('pointercancel', reset)
    }
  }, [])

  // Not scrollIntoView, which would move the page as well.
  useEffect(() => {
    const element = strip.current!
    const cell = element.children[current] as HTMLElement | undefined
    if (!cell) return
    const left = cell.offsetLeft
    if (left < element.scrollLeft || left + cell.offsetWidth > element.scrollLeft + element.clientWidth) {
      element.scrollLeft = left - element.clientWidth / 3
    }
  }, [current])

  return (
    <div ref={strip} className="bar-strip" role="group" aria-label="Bars" onPointerDown={down} onContextMenu={event => event.preventDefault()}>
      {Array.from({ length: bars }, (_, bar) => (
        <button
          key={bar}
          type="button"
          // The arrow keys reach every bar, without hundreds of tab stops.
          tabIndex={-1}
          data-bar={bar}
          aria-label={`Bar ${bar + 1}`}
          aria-current={bar === current ? 'true' : undefined}
          className={range && bar >= range.startBar && bar <= range.endBar ? 'looped' : undefined}
          disabled={disabled}
          // A click without a pointer, as from a screen reader.
          onClick={event => event.detail === 0 && onJump(bar)}
        >
          {bar % 4 === 0 ? bar + 1 : ''}
        </button>
      ))}
    </div>
  )
}
