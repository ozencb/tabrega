import { useId, useRef, type KeyboardEvent, type ReactNode, type ToggleEvent } from 'react'

export interface MenuItem {
  label: string
  detail?: string
  checked?: boolean
  onSelect(): void
}

interface Props {
  label: string
  className?: string
  items: MenuItem[]
  children: ReactNode
}

/** A button that opens a list of actions. The browser's popover gives light dismiss and Escape. */
export function Menu({ label, className = 'button', items, children }: Props) {
  const id = useId()
  const button = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLDivElement>(null)

  // The browser opens the list before this runs, so it stays hidden until it is in the right place.
  function place(event: ToggleEvent<HTMLDivElement>) {
    if (!button.current || !list.current) return
    if (event.newState !== 'open') {
      list.current.style.visibility = 'hidden'
      return
    }
    const anchor = button.current.getBoundingClientRect()
    const { width, height } = list.current.getBoundingClientRect()
    const left = Math.min(Math.max(8, anchor.right - width), innerWidth - width - 8)
    const below = anchor.bottom + 4
    const top = below + height > innerHeight - 8 ? Math.max(8, anchor.top - height - 4) : below
    Object.assign(list.current.style, { left: `${left}px`, top: `${top}px`, visibility: 'visible' })
    list.current.querySelector('button')?.focus()
  }

  function move(event: KeyboardEvent<HTMLDivElement>) {
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
    if (!step) return
    event.preventDefault()
    const buttons = [...event.currentTarget.querySelectorAll('button')]
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
    buttons[(index + step + buttons.length) % buttons.length]?.focus()
  }

  return (
    <>
      <button ref={button} type="button" className={className} aria-label={label} title={label} aria-haspopup="menu" popoverTarget={id}>
        {children}
      </button>
      <div ref={list} id={id} className="menu" role="menu" aria-label={label} popover="auto" style={{ visibility: 'hidden' }} onToggle={place} onKeyDown={move}>
        {items.map(item => (
          <button
            key={item.label}
            type="button"
            role={item.checked === undefined ? 'menuitem' : 'menuitemradio'}
            {...(item.checked === undefined ? {} : { 'aria-checked': item.checked })}
            onClick={() => {
              list.current?.hidePopover()
              item.onSelect()
            }}
          >
            {item.label}
            {item.detail && <small>{item.detail}</small>}
          </button>
        ))}
      </div>
    </>
  )
}
