import { IMPORT_EXTENSIONS } from '@tabrega/shared/formats'
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { api, type UploadResult } from '../api.ts'
import { useChange } from '../queries.ts'
import { Dialog } from '../ui/Dialog.tsx'
import { Icon } from '../ui/Icon.tsx'
import { Key } from '../ui/Key.tsx'
import { Menu } from '../ui/Menu.tsx'
import { useToast } from '../ui/Toast.tsx'
import { TextDialog } from './TextDialog.tsx'

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

export function AddMenu() {
  const toast = useToast()
  const navigate = useNavigate()
  const picker = useRef<HTMLInputElement>(null)
  const [dialog, setDialog] = useState<'link' | 'new' | null>(null)
  const [problems, setProblems] = useState<UploadResult[]>([])

  const upload = useChange(api.upload, ({ results }) => {
    const added = results.filter(result => !result.error)
    const converted = added.filter(result => result.converted).length
    if (added.length) {
      const message = added.length === 1 ? `Added ${added[0]!.song.title}` : `Added ${count(added.length, 'song')}`
      toast(converted ? `${message}. Converted to alphaTex. Keep your original ${converted === 1 ? 'file' : 'files'}.` : message)
    }
    setProblems(results.filter(result => result.error || result.converted?.lost.length))
  })
  const { mutate } = upload

  useEffect(() => {
    const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes('Files')
    const over = (event: DragEvent) => hasFiles(event) && event.preventDefault()
    const drop = (event: DragEvent) => {
      if (!hasFiles(event)) return
      event.preventDefault()
      const files = [...event.dataTransfer!.files]
      if (files.length) mutate(files)
    }
    addEventListener('dragover', over)
    addEventListener('drop', drop)
    return () => {
      removeEventListener('dragover', over)
      removeEventListener('drop', drop)
    }
  }, [mutate])

  const link = useChange(api.addSource, ({ source, skipped }) => {
    setDialog(null)
    const songs = source.kind === 'files' ? 'Linked the song' : `Linked ${source.name} with ${count(source.songCount, 'song')}`
    toast(skipped ? `${songs}. ${count(skipped, 'entry was', 'entries were')} skipped because they are not valid.` : songs)
    void navigate(`/?source=${source.id}`)
  })
  const create = useChange(
    ({ title, artist }: { title: string; artist: string }) => api.newSong(title, artist),
    song => void navigate(`/songs/${song.id}/edit`),
  )

  return (
    <>
      <Menu
        label="Add"
        className="button primary"
        hotkey="n"
        items={[
          { label: 'Upload files', detail: 'Guitar Pro, MusicXML or alphaTex', onSelect: () => picker.current?.click() },
          { label: 'Paste a text tab', detail: 'Rhythm is guessed from spacing', onSelect: () => void navigate('/paste') },
          { label: 'Link a collection or file', detail: 'Play songs kept somewhere else', onSelect: () => setDialog('link') },
          { label: 'New blank song', detail: 'Write it as text', onSelect: () => setDialog('new') },
        ]}
      >
        <Icon name="plus" />
        <span className="wide-only">{upload.isPending ? 'Adding' : 'Add'}</span>
        <Key k="N" />
      </Menu>
      <input
        ref={picker}
        type="file"
        multiple
        hidden
        accept={['.atex', ...IMPORT_EXTENSIONS].join()}
        onChange={event => {
          const files = [...(event.target.files ?? [])]
          event.target.value = ''
          if (files.length) mutate(files)
        }}
      />

      {dialog === 'link' && (
        <TextDialog
          title="Link a collection or file"
          text="Paste a link to a GitHub repository, a collection.json file, or a single song. Songs stay where they are until you save a copy."
          fields={[{ name: 'url', label: 'Link', placeholder: 'https://github.com/someone/their-tabs' }]}
          action="Add link"
          busy={link.isPending}
          error={link.error?.message}
          onSubmit={({ url = '' }) => link.mutate(url)}
          onClose={() => {
            link.reset()
            setDialog(null)
          }}
        />
      )}
      {dialog === 'new' && (
        <TextDialog
          title="New blank song"
          fields={[{ name: 'title', label: 'Title' }, { name: 'artist', label: 'Artist', optional: true }]}
          action="Create song"
          busy={create.isPending}
          error={create.error?.message}
          onSubmit={({ title = '', artist = '' }) => create.mutate({ title, artist })}
          onClose={() => setDialog(null)}
        />
      )}
      {problems.length > 0 && (
        <Dialog title={problems.some(result => result.error) ? 'Some files were not added' : 'Some details were lost'} onClose={() => setProblems([])}>
          <ul>
            {problems.map((result, index) => (
              <li key={index} className="problem">
                <strong>{result.name}</strong>
                <br />
                {result.error ? result.error.message : `Added without: ${result.converted?.lost.join(', ')}.`}
              </li>
            ))}
          </ul>
          <div className="actions">
            <button type="button" className="button primary" onClick={() => setProblems([])}>
              Close
            </button>
          </div>
        </Dialog>
      )}
    </>
  )
}
