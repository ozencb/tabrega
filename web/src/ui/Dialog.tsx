import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from 'react'

interface Props {
  title: string
  onClose(): void
  children: ReactNode
  className?: string
  onKeyDown?(event: KeyboardEvent<HTMLDialogElement>): void
}

export function Dialog({ title, onClose, children, className, onKeyDown }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()

  useEffect(() => {
    const dialog = ref.current
    if (dialog && !dialog.open) dialog.showModal()
  }, [])

  return (
    <dialog ref={ref} className={className} aria-labelledby={titleId} onClose={onClose} onKeyDown={onKeyDown}>
      <h2 id={titleId}>{title}</h2>
      {children}
    </dialog>
  )
}

interface ConfirmProps extends Props {
  action: string
  danger?: boolean
  onConfirm(): void
}

export function ConfirmDialog({ action, danger, onConfirm, onClose, title, children }: ConfirmProps) {
  return (
    <Dialog title={title} onClose={onClose}>
      <p>{children}</p>
      <div className="actions">
        <button type="button" className="button outline" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className={`button ${danger ? 'danger' : 'primary'}`} onClick={onConfirm}>
          {action}
        </button>
      </div>
    </Dialog>
  )
}
