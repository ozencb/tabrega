import type { FormEvent } from 'react'
import { Dialog } from '../ui/Dialog.tsx'

interface Props {
  title: string
  text?: string
  fields: { name: string; label: string; value?: string; placeholder?: string; optional?: boolean }[]
  action: string
  busy: boolean
  error: string | undefined
  onSubmit(values: Record<string, string>): void
  onClose(): void
}

export function TextDialog({ title, text, fields, action, busy, error, onSubmit, onClose }: Props) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const values = [...new FormData(event.currentTarget)].map(([name, value]) => [name, String(value).trim()])
    onSubmit(Object.fromEntries(values))
  }

  return (
    <Dialog title={title} onClose={onClose}>
      {text && <p>{text}</p>}
      <form onSubmit={submit}>
        {fields.map((field, index) => (
          <label className="field" key={field.name}>
            <span>{field.label}</span>
            <input
              name={field.name}
              defaultValue={field.value}
              placeholder={field.placeholder}
              required={!field.optional}
              pattern={field.optional ? undefined : '.*\\S.*'}
              maxLength={field.name === 'url' ? 4000 : 200}
              autoComplete="off"
              autoFocus={index === 0}
            />
          </label>
        ))}
        {error && (
          <div className="problem" role="alert">
            {error}
          </div>
        )}
        <div className="actions">
          <button type="button" className="button outline" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="button primary" disabled={busy}>
            {action}
          </button>
        </div>
      </form>
    </Dialog>
  )
}
