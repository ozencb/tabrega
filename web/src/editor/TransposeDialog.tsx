import './editor.css'
import { useQuery } from '@tanstack/react-query'
import type { Song } from '@tabrega/shared/api'
import { useState, type FormEvent } from 'react'
import { api } from '../api.ts'
import { readJam } from '../jam/jam-file.ts'
import { useChange } from '../queries.ts'
import { Dialog } from '../ui/Dialog.tsx'
import { useToast } from '../ui/Toast.tsx'
import { openSong, type SongDoc } from './song-edit.ts'
import { readSongText } from './song-text.ts'
import { transpose, type TransposeOptions } from './transpose.ts'
import { pitch, TUNINGS } from './tunings.ts'

const MOST = 12
const SHIFTS = Array.from({ length: MOST * 2 + 1 }, (_, i) => MOST - i)
const LAST_CAPO = 12
/** Tunings further away than this belong to another instrument. */
const NEAR = 4

const describeShift = (shift: number) =>
  shift === 0 ? 'Same key' : `${shift > 0 ? 'Up' : 'Down'} ${Math.abs(shift)} ${Math.abs(shift) === 1 ? 'semitone' : 'semitones'}`

const titleFor = (title: string, shift: number) => `${title} (${shift === 0 ? 'retuned' : `${shift > 0 ? 'up' : 'down'} ${Math.abs(shift)}`})`

/** On a phone, a message under a long form would be out of sight. */
const reveal = (element: HTMLElement | null) => element?.scrollIntoView({ block: 'nearest' })

async function load(song: Song): Promise<SongDoc> {
  const content = readSongText((await api.songFile(song.id)).bytes)
  if (!content) throw new Error('This song could not be read as text.')
  if (readJam(content.text)) throw new Error('This is a jam. Open it in Jam to change its key.')
  const doc = openSong(content.text)
  if ('reason' in doc) throw new Error('This song has mistakes, or uses notation that cannot be transposed yet.')
  return doc
}

interface Props {
  song: Song
  onSaved(id: number): void
  onClose(): void
}

export function TransposeDialog({ song, onSaved, onClose }: Props) {
  const file = useQuery({ queryKey: ['transpose', song.id], queryFn: () => load(song), staleTime: Infinity, gcTime: 0 })
  return (
    <Dialog title="Transpose or retune" onClose={onClose}>
      {file.data ? (
        <Form song={song} doc={file.data} onSaved={onSaved} onClose={onClose} />
      ) : (
        <>
          {file.error && (
            <div className="problem" role="alert">
              {file.error.message}
            </div>
          )}
          <div className="actions" aria-busy={file.isPending}>
            <button type="button" className="button outline" onClick={onClose}>
              Close
            </button>
          </div>
        </>
      )}
    </Dialog>
  )
}

function Form({ song, doc, onSaved, onClose }: Props & { doc: SongDoc }) {
  const toast = useToast()
  const [shift, setShift] = useState(0)
  const [tracks, setTracks] = useState<TransposeOptions['tracks']>({})
  const [ownTitle, setOwnTitle] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const title = ownTitle ?? titleFor(song.title, shift)
  const changed = shift !== 0 || Object.values(tracks).some(track => track.tuning || track.capo !== undefined)

  const save = useChange(
    async ({ text }: { text: string; changed: string[] }) => {
      const [result] = (await api.upload([new File([text], 'transposed.atex')])).results
      if (!result || result.error) throw new Error(result?.error?.message ?? 'The song could not be saved.')
      return result.song
    },
    (saved, { changed }) => {
      toast(`Saved ${saved.title} to your library${changed.length ? `. Check it: ${changed.join(', ')}.` : ''}`)
      onClose()
      onSaved(saved.id)
    },
  )

  const changeTrack = (index: number, part: TransposeOptions['tracks'][number]) => {
    setProblem(null)
    setTracks({ ...tracks, [index]: { ...tracks[index], ...part } })
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    const result = transpose(doc, { shift, title: title.trim(), tracks })
    if ('problem' in result) setProblem(result.problem)
    else save.mutate(result)
  }

  return (
    <form onSubmit={submit}>
      <p>This saves a new song. The original stays as it is.</p>
      <label className="field">
        <span>Key</span>
        <select
          value={shift}
          onChange={event => {
            setProblem(null)
            setShift(Number(event.target.value))
          }}
        >
          {SHIFTS.map(value => (
            <option key={value} value={value}>
              {describeShift(value)}
            </option>
          ))}
        </select>
      </label>
      {doc.score.tracks.map((track, index) => {
        const [staff] = track.staves
        if (track.staves.length !== 1 || !staff!.isStringed || staff!.isPercussion) return null
        const now = staff!.tuning.join()
        const nowName = TUNINGS.find(([, strings]) => strings.map(pitch).join() === now)?.[0] ?? 'custom'
        const others = TUNINGS.filter(([, strings]) => strings.map(pitch).join() !== now && Math.abs(pitch(strings[0]!) - staff!.tuning[0]!) <= NEAR)
        const chosen = tracks[index]?.tuning
        return (
          <div key={index} role="group" aria-label={track.name || `Track ${index + 1}`} className="track-settings">
            <h3>{track.name || `Track ${index + 1}`}</h3>
            <div className="field-row">
              <label className="field">
                <span>Tuning</span>
                <select
                  value={others.find(([, strings]) => strings === chosen)?.[0] ?? ''}
                  onChange={event => changeTrack(index, { tuning: others.find(([name]) => name === event.target.value)?.[1] })}
                >
                  <option value="">Same ({nowName})</option>
                  {others.map(([name]) => (
                    <option key={name}>{name}</option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Capo</span>
                <select
                  value={tracks[index]?.capo ?? staff!.capo}
                  onChange={event => changeTrack(index, { capo: Number(event.target.value) === staff!.capo ? undefined : Number(event.target.value) })}
                >
                  {Array.from({ length: Math.max(LAST_CAPO, staff!.capo) + 1 }, (_, fret) => (
                    <option key={fret} value={fret}>
                      {fret === 0 ? 'None' : `Fret ${fret}`}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>
        )
      })}
      <label className="field">
        <span>Title of the new song</span>
        <input value={title} required pattern=".*\S.*" maxLength={200} autoComplete="off" onChange={event => setOwnTitle(event.target.value)} />
      </label>
      {problem && (
        <div className="problem" role="alert" ref={reveal}>
          {problem}
        </div>
      )}
      <div className="actions">
        <button type="button" className="button outline" onClick={onClose}>
          Cancel
        </button>
        <button type="submit" className="button primary" disabled={!changed || save.isPending}>
          Save as new song
        </button>
      </div>
    </form>
  )
}
