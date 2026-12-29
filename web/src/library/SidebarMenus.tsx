import type { Setlist, Source } from '@tabrega/shared/api'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { api } from '../api.ts'
import { isDemo } from '../demo.ts'
import { useChange } from '../queries.ts'
import { ConfirmDialog } from '../ui/Dialog.tsx'
import { Icon } from '../ui/Icon.tsx'
import { Menu } from '../ui/Menu.tsx'
import { useToast } from '../ui/Toast.tsx'
import { TextDialog } from './TextDialog.tsx'

export function SetlistMenu({ list }: { list: Setlist }) {
  const navigate = useNavigate()
  const [dialog, setDialog] = useState<'rename' | 'delete' | null>(null)
  const rename = useChange((name: string) => api.updateSetlist(list.id, { name }), () => setDialog(null))
  const remove = useChange(() => api.deleteSetlist(list.id), () => void navigate('/'))
  return (
    <>
      <Menu
        label={`Options for ${list.name}`}
        items={[
          { label: 'Rename', onSelect: () => setDialog('rename') },
          { label: 'Delete', onSelect: () => setDialog('delete') },
        ]}
      >
        <Icon name="more" />
      </Menu>
      {dialog === 'rename' && (
        <TextDialog
          title="Rename setlist"
          fields={[{ name: 'name', label: 'Name', value: list.name }]}
          action="Rename"
          busy={rename.isPending}
          error={rename.error?.message}
          onSubmit={({ name = '' }) => rename.mutate(name)}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === 'delete' && (
        <ConfirmDialog title={`Delete ${list.name}?`} action="Delete" danger onConfirm={() => remove.mutate(undefined)} onClose={() => setDialog(null)}>
          The songs stay in your library.
        </ConfirmDialog>
      )}
    </>
  )
}

export function NewSetlist({ onCreated }: { onCreated(): void }) {
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const create = useChange(api.createSetlist, list => {
    setOpen(false)
    onCreated()
    void navigate(`/?setlist=${list.id}`)
  })
  return (
    <>
      <button type="button" className="button" aria-label="New setlist" title="New setlist" onClick={() => setOpen(true)}>
        <Icon name="plus" />
      </button>
      {open && (
        <TextDialog
          title="New setlist"
          fields={[{ name: 'name', label: 'Name' }]}
          action="Create"
          busy={create.isPending}
          error={create.error?.message}
          onSubmit={({ name = '' }) => create.mutate(name)}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  )
}

export function SourceMenu({ source }: { source: Source }) {
  const toast = useToast()
  const navigate = useNavigate()
  const [removing, setRemoving] = useState(false)
  const rescan = useChange(api.rescan, ({ added, moved, missing, unreadable }) =>
    toast(
      `Rescan finished: ${added} added, ${moved} moved, ${missing} missing.${unreadable.length ? ` Could not open ${unreadable.slice(0, 3).join(', ')}${unreadable.length > 3 ? ` and ${unreadable.length - 3} more` : ''}.` : ''}`,
    ),
  )
  const refresh = useChange(api.refreshSource, result => toast(result.source.error ?? `${result.source.name} is up to date.`))
  const remove = useChange(api.removeSource, () => void navigate('/'))
  if (source.kind === 'files' || isDemo) return null

  return (
    <>
      <Menu
        label={`Options for ${source.name}`}
        items={
          source.kind === 'library'
            ? [{ label: 'Rescan', detail: 'Find files added or changed on disk', onSelect: () => rescan.mutate(undefined) }]
            : [
                { label: 'Refresh', onSelect: () => refresh.mutate(source.id) },
                { label: 'Remove', onSelect: () => setRemoving(true) },
              ]
        }
      >
        <Icon name="more" />
      </Menu>
      {removing && (
        <ConfirmDialog title={`Remove ${source.name}?`} action="Remove" danger onConfirm={() => remove.mutate(source.id)} onClose={() => setRemoving(false)}>
          Its songs leave your library, along with their favorites and places in setlists. Songs you saved a copy of stay.
        </ConfirmDialog>
      )}
    </>
  )
}
