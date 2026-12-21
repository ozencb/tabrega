import '../player/player.css'
import './editor.css'
import type { model } from '@coderline/alphatab'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { Song } from '@tabrega/shared/api'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useBlocker, useNavigate, useParams, useSearchParams } from 'react-router'
import { api, ApiFailure } from '../api.ts'
import { parseTex, type TextError } from '../player/parse-song.ts'
import { ScorePlayer } from '../player/score-player.ts'
import { refreshLibrary } from '../queries.ts'
import { ConfirmDialog, Dialog } from '../ui/Dialog.tsx'
import { Icon } from '../ui/Icon.tsx'
import { useToast } from '../ui/Toast.tsx'
import { readSongText, type SongText } from './song-text.ts'
import { TextPane } from './TextPane.tsx'

const PARSE_DELAY_MS = 300

export function EditorPage() {
  const id = Number(useParams().id)
  const details = useQuery({ queryKey: ['song', id], queryFn: () => api.song(id), staleTime: 0 })
  const file = useQuery({ queryKey: ['editor-file', id], queryFn: () => api.songFile(id), staleTime: Infinity, gcTime: 0 })
  const content = useMemo(() => file.data && readSongText(file.data.bytes), [file.data])
  const song = details.data?.song
  const problem = details.error ?? file.error

  // A new load replaces the text, so it happens only when the page opens or the user asks for it.
  if (song?.editable && file.data && content) {
    return <Editor key={`${id}-${file.dataUpdatedAt}`} song={song} content={content} hash={file.data.hash} reload={() => void file.refetch()} />
  }
  const reason =
    problem?.message ??
    (song && !song.editable
      ? 'Only alphaTex songs in your library can be edited. Save a copy of a linked song first.'
      : content === null
        ? 'This file is not saved as UTF-8 text, so editing it here could damage it. Convert it to UTF-8 first.'
        : null)
  return (
    <div className="page">
      <header className="topbar">
        <Link className="button" to={`/songs/${id}`} aria-label="Back to player">
          <Icon name="back" />
        </Link>
        <h1 className="player-title grow">{song?.title}</h1>
      </header>
      {reason && (
        <main className="notice">
          <h2>This song cannot be edited</h2>
          <p>{reason}</p>
        </main>
      )}
    </div>
  )
}

interface Props {
  song: Song
  content: SongText
  hash: string
  reload(): void
}

function Editor({ song, content, hash, reload }: Props) {
  const client = useQueryClient()
  const navigate = useNavigate()
  const toast = useToast()
  const [params] = useSearchParams()
  const [text, setText] = useState(content.text)
  const [saved, setSaved] = useState({ text: content.text, hash })
  const [saving, setSaving] = useState(false)
  const [conflict, setConflict] = useState(false)
  const [errors, setErrors] = useState<TextError[]>([])
  const [score, setScore] = useState<model.Score | null>(null)
  const [track, setTrack] = useState(0)
  const dirty = text !== saved.text
  const leaving = useRef(false)

  useEffect(() => {
    const parse = () => {
      const result = parseTex(text)
      setErrors('errors' in result ? result.errors : [])
      if ('score' in result) setScore(result.score)
    }
    if (!score) return parse()
    const timer = setTimeout(parse, PARSE_DELAY_MS)
    return () => clearTimeout(timer)
  }, [text])

  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && !leaving.current && currentLocation.pathname !== nextLocation.pathname)
  useEffect(() => {
    if (!dirty) return
    const ask = (event: BeforeUnloadEvent) => event.preventDefault()
    addEventListener('beforeunload', ask)
    return () => removeEventListener('beforeunload', ask)
  }, [dirty])

  async function save() {
    if (!dirty || saving) return
    setSaving(true)
    try {
      const result = await api.saveText(song.id, content.toFile(text), saved.hash)
      setSaved({ text, hash: result.hash })
      toast('errors' in parseTex(text) ? 'Saved with errors' : 'Saved')
      void refreshLibrary(client)
    } catch (error) {
      if (error instanceof ApiFailure && error.code === 'changed-on-disk') setConflict(true)
      else toast((error as Error).message)
    } finally {
      setSaving(false)
    }
  }

  async function saveAsNew() {
    try {
      const { results } = await api.upload([new File([content.toFile(text)], `${song.title}.atex`)])
      const result = results[0]
      if (!result || result.error) throw new Error(result?.error?.message ?? 'The song could not be saved.')
      leaving.current = true
      void refreshLibrary(client)
      toast('Saved as a new song')
      void navigate(`/songs/${result.song.id}/edit`, { replace: true })
    } catch (error) {
      toast((error as Error).message)
    }
  }

  return (
    <div className="page">
      <header className="topbar">
        <Link className="button" to={`/songs/${song.id}?${params}`} aria-label="Back to player" title="Back to player">
          <Icon name="back" />
        </Link>
        <div className="grow">
          <h1 className="player-title">Edit {song.title}</h1>
          <small className="muted">{dirty ? 'Unsaved changes' : 'All changes saved'}</small>
        </div>
        {score && score.tracks.length > 1 && (
          <select className="track-select" aria-label="Track shown" value={track} onChange={event => setTrack(Number(event.target.value))}>
            {score.tracks.map(({ name }, index) => (
              <option key={index} value={index}>
                {name || `Track ${index + 1}`}
              </option>
            ))}
          </select>
        )}
        <button type="button" className="button primary" disabled={!dirty || saving} onClick={() => void save()}>
          Save
        </button>
      </header>
      <main className="split">
        <section className="source" aria-label="Text">
          <TextPane initial={content.text} errors={errors} onChange={setText} onSave={() => void save()} />
          <div className={`problems ${errors.length ? 'bad' : ''}`} role="log" aria-label="Problems">
            {errors.length === 0 && 'No errors. The score updates as you type.'}
            {errors.slice(0, 20).map((error, index) => (
              <div key={index}>
                Line {error.line}, column {error.column}: {error.message}
              </div>
            ))}
          </div>
        </section>
        <Preview score={score} track={track} />
      </main>

      {blocker.state === 'blocked' && (
        <ConfirmDialog title="Leave without saving?" action="Discard changes" danger onConfirm={() => blocker.proceed()} onClose={() => blocker.reset()}>
          Your changes to this song will be lost.
        </ConfirmDialog>
      )}
      {conflict && (
        <Dialog title="This song changed on disk" onClose={() => setConflict(false)}>
          <p>Someone or something else changed this file since you opened it. Nothing has been overwritten.</p>
          <div className="actions">
            <button type="button" className="button outline" onClick={reload}>
              Load the version on disk
            </button>
            <button type="button" className="button primary" onClick={() => void saveAsNew()}>
              Save as new song
            </button>
          </div>
        </Dialog>
      )}
    </div>
  )
}

function Preview({ score, track }: { score: model.Score | null; track: number }) {
  const scroller = useRef<HTMLElement>(null)
  const host = useRef<HTMLDivElement>(null)
  const [player, setPlayer] = useState<ScorePlayer | null>(null)

  useEffect(() => {
    const next = new ScorePlayer(host.current!, scroller.current!)
    setPlayer(next)
    return () => {
      next.destroy()
      setPlayer(null)
    }
  }, [])
  useEffect(() => player?.showTrack(track), [player, track])
  useEffect(() => {
    if (score) player?.showScore(score)
  }, [player, score])

  return (
    <section className="score-sheet" ref={scroller} aria-label="Score">
      <div className="score" ref={host} />
    </section>
  )
}
