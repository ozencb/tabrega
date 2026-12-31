import type { Song } from '@tabrega/shared/api'
import { useState } from 'react'
import { api, ApiFailure } from '../api.ts'
import { isDemo } from '../demo.ts'
import { useChange } from '../queries.ts'
import { ConfirmDialog } from '../ui/Dialog.tsx'
import { Icon } from '../ui/Icon.tsx'
import { Menu, type MenuItem } from '../ui/Menu.tsx'
import { useToast } from '../ui/Toast.tsx'
import { AddToSetlist } from './AddToSetlist.tsx'
import { downloadSong, type ExportFormat } from './download.ts'

const LINKED_FILES_ID = 2

interface Props {
  song: Song
  onRemoveFromSetlist?: (() => void) | undefined
  onDeleted?: () => void
  /** Given where the score is shown. */
  onPrint?: (() => void) | undefined
}

export function SongMenu({ song, onRemoveFromSetlist, onDeleted, onPrint }: Props) {
  const toast = useToast()
  const [dialog, setDialog] = useState<'setlist' | 'delete' | null>(null)
  const remove = useChange(api.deleteSong, () => {
    toast(song.linked ? `Removed the link to ${song.title}` : `Deleted ${song.title}`)
    setDialog(null)
    onDeleted?.()
  })

  const save = (format: ExportFormat) =>
    void downloadSong(song, format).catch((error: unknown) => {
      // The server's messages say what to do. Anything else is from converting.
      toast(error instanceof ApiFailure ? error.message : `${song.title} could not be ${format === 'stored' ? 'downloaded' : 'saved as Guitar Pro'}.`)
    })

  const items: MenuItem[] = [{ label: 'Add to setlist', onSelect: () => setDialog('setlist') }]
  if (onRemoveFromSetlist) items.push({ label: 'Remove from setlist', onSelect: onRemoveFromSetlist })
  if (onPrint) items.push({ label: 'Print', onSelect: onPrint })
  if (!song.unavailable) {
    items.push({ label: 'Download', onSelect: () => save('stored') }, { label: 'Download as Guitar Pro', onSelect: () => save('guitar-pro') })
  }
  if (isDemo) {
    // Files and links belong to whoever runs the demo.
  } else if (!song.linked) items.push({ label: 'Delete', onSelect: () => setDialog('delete') })
  else if (song.sourceId === LINKED_FILES_ID || song.unavailable === 'removed-from-source') {
    items.push({ label: 'Remove link', onSelect: () => remove.mutate(song.id) })
  }

  return (
    <>
      <Menu label={`Options for ${song.title}`} items={items}>
        <Icon name="more" />
      </Menu>
      {dialog === 'setlist' && <AddToSetlist song={song} onClose={() => setDialog(null)} />}
      {dialog === 'delete' && (
        <ConfirmDialog title={`Delete ${song.title}?`} action="Delete" danger onConfirm={() => remove.mutate(song.id)} onClose={() => setDialog(null)}>
          {`The file ${song.path} will be removed from the library folder. This cannot be undone.`}
        </ConfirmDialog>
      )}
    </>
  )
}
