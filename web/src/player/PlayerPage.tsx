import './player.css'
import type { model } from '@coderline/alphatab'
import { useQuery } from '@tanstack/react-query'
import type { PlayerState, Song } from '@tabrega/shared/api'
import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { api } from '../api.ts'
import { SongMenu } from '../library/SongMenu.tsx'
import { useChange, useFavorite, useSetlists, useSongs } from '../queries.ts'
import { ConfirmDialog } from '../ui/Dialog.tsx'
import { Icon } from '../ui/Icon.tsx'
import { IconButton } from '../ui/IconButton.tsx'
import { useToast } from '../ui/Toast.tsx'
import { parseSong, type TextError } from './parse-song.ts'
import { PlayerBar, type Panel } from './PlayerBar.tsx'
import { ScorePlayer } from './score-player.ts'
import { SpeedPanel } from './SpeedPanel.tsx'
import { TracksPanel } from './TracksPanel.tsx'
import { DEFAULT_TRAINER, finishPass, passSpeeds, startTrainer, type TrainerRun } from './trainer.ts'
import { TrainerPanel, type TrainerOptions } from './TrainerPanel.tsx'
import { fitState, usePlayerState } from './usePlayerState.ts'

export function PlayerPage() {
  const id = Number(useParams().id)
  const details = useQuery({ queryKey: ['song', id], queryFn: () => api.song(id), staleTime: 0 })
  const file = useQuery({ queryKey: ['player-file', id], queryFn: () => api.songFile(id), staleTime: Infinity, gcTime: 0 })
  const song = details.data?.song
  const parsed = useMemo(() => (song && file.data ? parseSong(song.path, file.data.bytes) : null), [song?.path, file.data])
  // Once a song is open, a failed refresh must not take it away.
  const problem = parsed ? null : (details.error ?? file.error)

  return (
    <div className="page">
      <PlayerHeader song={song} />
      {problem ? (
        <main className="notice">
          <h2>This song could not be opened</h2>
          <p>{problem.message}</p>
          <button type="button" className="button primary" onClick={() => void (details.refetch(), file.refetch())}>
            Try again
          </button>
        </main>
      ) : parsed && 'errors' in parsed ? (
        <Mistakes errors={parsed.errors} />
      ) : parsed && details.data ? (
        <Player key={`${id}-${file.dataUpdatedAt}`} song={details.data.song} saved={details.data.state} score={parsed.score} />
      ) : (
        <main className="score-sheet" aria-busy="true" />
      )}
    </div>
  )
}

const PANEL_NAMES: Record<Panel, string> = { speed: 'Speed', trainer: 'Speed trainer', tracks: 'Tracks' }

function Mistakes({ errors }: { errors: TextError[] }) {
  return (
    <main className="score-sheet">
      <div className="mistakes">
        <h2>This song has mistakes in its text</h2>
        <ul>
          {errors.slice(0, 20).map((error, index) => (
            <li key={index} className="problem">
              Line {error.line}, column {error.column}: {error.message}
            </li>
          ))}
        </ul>
      </div>
    </main>
  )
}

function EditButton({ song, query }: { song: Song; query: string }) {
  const navigate = useNavigate()
  const [asking, setAsking] = useState(false)
  const copy = useChange(api.saveCopy, saved => void navigate(`/songs/${saved.id}/edit${query}`))
  const label = (
    <>
      <Icon name="edit" />
      <span className="wide-only">Edit</span>
    </>
  )
  if (song.editable) {
    return (
      <Link className="button" to={`/songs/${song.id}/edit${query}`} aria-label="Edit" title="Edit">
        {label}
      </Link>
    )
  }
  if (!song.linked || !song.path.toLowerCase().endsWith('.atex')) return null
  return (
    <>
      <button type="button" className="button" aria-label="Edit" title="Edit" onClick={() => setAsking(true)}>
        {label}
      </button>
      {asking && (
        <ConfirmDialog title="Save a copy to edit" action="Save copy and edit" onConfirm={() => copy.mutate(song.id)} onClose={() => setAsking(false)}>
          This song is kept somewhere else. Editing works on your own copy, and the original stays as it is.
        </ConfirmDialog>
      )}
    </>
  )
}

function PlayerHeader({ song }: { song: Song | undefined }) {
  const navigate = useNavigate()
  const toast = useToast()
  const favorite = useFavorite()
  const [params] = useSearchParams()
  const setlistId = Number(params.get('setlist'))
  const setlist = useSetlists().data?.find(list => list.id === setlistId)
  const songs = useSongs().data
  const query = setlist ? `?setlist=${setlist.id}` : ''
  const save = useChange(api.saveCopy, copy => {
    toast(`Saved ${copy.title} to your library`)
    void navigate(`/songs/${copy.id}${query}`, { replace: true })
  })

  // Songs that cannot be played right now are skipped.
  const playable = setlist?.songIds.filter(id => id === song?.id || songs?.some(other => other.id === id && !other.unavailable)) ?? []
  const position = song ? playable.indexOf(song.id) : -1
  const go = (step: number) => void navigate(`/songs/${playable[position + step]}${query}`, { replace: true })

  return (
    <header className="topbar">
      <Link className="button" to={`/${query}`} aria-label="Back to library" title="Back to library">
        <Icon name="back" />
      </Link>
      <div className="grow">
        <h1 className="player-title">{song?.title}</h1>
        <small className="muted">{setlist?.name ?? song?.sourceName}</small>
      </div>
      {setlist && song && (
        <>
          <IconButton icon="back" label="Previous song" disabled={position < 1} onClick={() => go(-1)} />
          <IconButton icon="next" label="Next song" disabled={position < 0 || position >= playable.length - 1} onClick={() => go(1)} />
        </>
      )}
      {song && (
        <>
          {song.linked && (
            <button type="button" className="button" aria-label="Save to my library" title="Save to my library" disabled={save.isPending} onClick={() => save.mutate(song.id)}>
              <Icon name="save" />
              <span className="wide-only">Save</span>
            </button>
          )}
          <EditButton song={song} query={query} />
          <IconButton
            icon="heart"
            label="Favorite"
            className={song.favorite ? 'active' : ''}
            aria-pressed={song.favorite}
            onClick={() => favorite.mutate(song)}
          />
          <SongMenu song={song} onDeleted={() => void navigate(`/${query}`)} />
        </>
      )}
    </header>
  )
}

interface PlayerProps {
  song: Song
  saved: PlayerState | null
  score: model.Score
}

function Player({ song, saved, score }: PlayerProps) {
  const toast = useToast()
  const scroller = useRef<HTMLElement>(null)
  const host = useRef<HTMLDivElement>(null)
  const [player, setPlayer] = useState<ScorePlayer | null>(null)
  const [ready, setReady] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [panel, setPanel] = useState<Panel | null>(null)
  const [trainer, setTrainer] = useState<TrainerOptions>({ settings: DEFAULT_TRAINER, metronome: true, clickOnly: false })
  const [run, setRun] = useState<TrainerRun | null>(null)
  const training = run !== null
  const [state, change] = usePlayerState(song.id, fitState(saved, { bars: score.masterBars.length, tracks: score.tracks.length }))

  const onEvent = useEffectEvent((message: string) => toast(message))
  useEffect(() => {
    const next = new ScorePlayer(host.current!, scroller.current!)
    next.on('ready', () => setReady(true))
    next.on('playing', setPlaying)
    next.on('loop', loop => change({ loop }))
    next.on('passFinished', () => setRun(current => current && finishPass(current)))
    next.on('error', onEvent)
    setPlayer(next)
    return () => {
      next.destroy()
      setPlayer(null)
      setReady(false)
      setPlaying(false)
      setRun(null)
    }
  }, [change])

  useEffect(() => player?.showTracks(state.shownTracks), [player, state.shownTracks])
  useEffect(() => player?.setStaff(state.staff), [player, state.staff])
  const setSpeed = useEffectEvent((speed: number) => {
    if (!run) player?.setSpeed(speed)
  })
  useEffect(() => setSpeed(state.speed), [player, state.speed])
  const setLoop = useEffectEvent((loop: PlayerState['loop']) => {
    player?.setLoop(loop)
    if (run) startTraining()
  })
  useEffect(() => setLoop(state.loop), [player, state.loop])
  useEffect(() => player?.setClick(state.click || (training && trainer.metronome)), [player, state.click, training, trainer.metronome])
  useEffect(() => player?.setClickOnly(training && trainer.clickOnly), [player, training, trainer.clickOnly])
  useEffect(() => player?.setCountIn(state.countIn), [player, state.countIn])
  useEffect(() => player?.setTracks(state.tracks), [player, state.tracks])
  useEffect(() => player?.showScore(score), [player, score])

  function startTraining() {
    setRun(startTrainer(trainer.settings, state.speed))
    player?.startPasses(passSpeeds(trainer.settings))
  }

  function stopTraining(speed: number) {
    setRun(null)
    player?.stopPasses()
    player?.setSpeed(speed)
  }

  function changeSpeed(speed: number) {
    if (run) stopTraining(speed)
    change({ speed })
  }

  function toggleLoop() {
    if (state.loop || !player) return change({ loop: null })
    const bar = player.currentBar
    change({ loop: { startBar: bar, endBar: bar } })
    toast(
      matchMedia('(pointer: coarse)').matches
        ? 'Looping this bar. To loop more, hold a bar on the score, then drag.'
        : 'Looping this bar. To loop more, drag across the score.',
    )
  }

  const onKey = useEffectEvent((event: KeyboardEvent) => {
    const target = event.target as HTMLElement
    if (event.ctrlKey || event.metaKey || event.altKey || target.closest('dialog, [popover], input:not([type=range]):not([type=checkbox]), textarea')) return
    if (event.key === 'Escape') setPanel(null)
    if (!ready) return
    if (event.code === 'Space' && !target.closest('button, a, input')) {
      event.preventDefault()
      player?.playPause()
    } else if (event.key.toLowerCase() === 'l') {
      toggleLoop()
    }
  })
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKey(event)
    addEventListener('keydown', listener)
    return () => removeEventListener('keydown', listener)
  }, [])

  return (
    <>
      <main className="score-sheet" ref={scroller}>
        <div className="score" ref={host} aria-label={`Score of ${song.title}`} role="img" />
      </main>
      <div className="panel-anchor">
        {panel && (
          <section className="panel" aria-label={PANEL_NAMES[panel]}>
            {panel === 'speed' && <SpeedPanel speed={run?.speed ?? state.speed} onChange={changeSpeed} />}
            {panel === 'trainer' && (
              <TrainerPanel
                options={trainer}
                run={run}
                hasLoop={state.loop !== null}
                onChange={setTrainer}
                onStart={startTraining}
                onStop={() => stopTraining(state.speed)}
              />
            )}
            {panel === 'tracks' && <TracksPanel names={score.tracks.map(track => track.name)} state={state} onChange={change} />}
          </section>
        )}
      </div>
      <PlayerBar
        state={state}
        speed={run?.speed ?? state.speed}
        training={training}
        ready={ready}
        playing={playing}
        panel={panel}
        onPlay={() => player?.playPause()}
        onPanel={next => setPanel(panel === next ? null : next)}
        onLoop={toggleLoop}
        onClick={() => change({ click: !state.click })}
      />
    </>
  )
}
