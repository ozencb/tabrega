import type { Setlist, Song } from '@tabrega/shared/api'
import { api } from '../api.ts'
import { useChange, useSetlists } from '../queries.ts'
import { useToast } from '../ui/Toast.tsx'
import { TextDialog } from './TextDialog.tsx'
import { Dialog } from '../ui/Dialog.tsx'
import { useState } from 'react'

export function AddToSetlist({ song, onClose }: { song: Song; onClose(): void }) {
  const toast = useToast()
  const setlists = useSetlists().data ?? []
  const [creating, setCreating] = useState(false)
  const done = (list: Setlist) => {
    toast(`Added ${song.title} to ${list.name}`)
    onClose()
  }
  const add = useChange((list: Setlist) => api.updateSetlist(list.id, { songIds: [...list.songIds, song.id] }), done)
  const create = useChange(async (name: string) => {
    const list = await api.createSetlist(name)
    return api.updateSetlist(list.id, { songIds: [song.id] })
  }, done)

  if (creating || setlists.length === 0) {
    return (
      <TextDialog
        title={`Add ${song.title} to a setlist`}
        fields={[{ name: 'name', label: 'New setlist' }]}
        action="Create and add"
        busy={create.isPending}
        error={create.error?.message}
        onSubmit={({ name = '' }) => create.mutate(name)}
        onClose={onClose}
      />
    )
  }
  return (
    <Dialog title={`Add ${song.title} to a setlist`} onClose={onClose}>
      <div className="choices">
        {setlists.map(list => (
          <button key={list.id} type="button" className="button outline" disabled={add.isPending} onClick={() => add.mutate(list)}>
            {list.name}
          </button>
        ))}
      </div>
      <div className="actions">
        <button type="button" className="button outline" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="button" onClick={() => setCreating(true)}>
          <span className="accent">New setlist</span>
        </button>
      </div>
    </Dialog>
  )
}
