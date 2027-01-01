import './player.css'
import type { model } from '@coderline/alphatab'
import { useQuery } from '@tanstack/react-query'
import type { PlayerState, Song } from '@tabrega/shared/api'
import { lazy, Suspense, useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, type RefObject } from 'react'
import { Link, useNavigate, useNavigationType, useParams, useSearchParams } from 'react-router'
import { api } from '../api.ts'
import { isDemo } from '../demo.ts'
import { readJam } from '../jam/jam-file.ts'
import { savedMessage } from '../library/converted.ts'
import { SongMenu } from '../library/SongMenu.tsx'
import { useKeys, type KeyMap } from '../keys.ts'
import { useChange, useFavorite, useSetlists, useSongs } from '../queries.ts'
import { pitch, TUNINGS } from '../editor/tunings.ts'
import { stringNames, tuningName } from '../tools/tuning.ts'
import { ConfirmDialog } from '../ui/Dialog.tsx'
import { Icon } from '../ui/Icon.tsx'
import { IconButton } from '../ui/IconButton.tsx'
import { Key } from '../ui/Key.tsx'
import { usePopups } from '../ui/popups.tsx'
import { useToast } from '../ui/Toast.tsx'
import { stepSpeed, withEnd, withStart, type BarRange } from './loop.ts'
import { BarStrip } from './BarStrip.tsx'
import { neckStaff } from './neck-notes.ts'
import { parseSong, type TextError } from './parse-song.ts'
import { describeLoop, PlayerBar, type Panel } from './PlayerBar.tsx'
import { PlayerNeck, useNeckOpen } from './PlayerNeck.tsx'
import { ScorePlayer } from './score-player.ts'
import { SpeedPanel } from './SpeedPanel.tsx'
import { TracksPanel } from './TracksPanel.tsx'
import { DEFAULT_TRAINER, finishPass, passSpeeds, startTrainer, type TrainerRun } from './trainer.ts'
import { TrainerPanel, type TrainerOptions } from './TrainerPanel.tsx'
import { fitState, usePlayerState } from './usePlayerState.ts'
import { useWakeLock } from './wake-lock.ts'

const Tuner = lazy(async () => ({ default: (await import('../tools/Tuner.tsx')).Tuner }))

export function PlayerPage() {
  const id = Number(useParams().id)
  const details = useQuery({ queryKey: ['song', id], queryFn: () => api.song(id), staleTime: 0 })
  const file = useQuery({ queryKey: ['player-file', id], queryFn: () => api.songFile(id), staleTime: Infinity, gcTime: 0 })
  const song = details.data?.song
  const parsed = useMemo(() => (song && file.data ? parseSong(song.path, file.data.bytes) : null), [song?.path, file.data])
  const isJam = useMemo(() => {
    const jam = file.data && readJam(new TextDecoder().decode(file.data.bytes))
    return !!jam && 'jam' in jam
  }, [file.data])
  // Once a song is open, a failed refresh must not take it away.
  const problem = parsed ? null : (details.error ?? file.error)
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const setlist = Number(params.get('setlist'))
  const { running, next } = useSetlistRun(song)
  // Opening, reloading and going back are all POP. Sound starts only when the run itself moves here.
  const autoStart = useNavigationType() !== 'POP' && running
  const back = () => void navigate(setlist ? `/?setlist=${setlist}` : '/')
  const player = useRef<ScorePlayer | null>(null)
  const [tuning, setTuning] = useState<string[]>([])
  const openTuner = useRef<(() => void) | null>(null)
  // With a player shown, Escape is its to handle, as it may have a panel to close first.
  const playable = !problem && parsed && !('errors' in parsed) && details.data
  useKeys(playable ? {} : { Escape: back })

  return (
    <div className="page">
      <PlayerHeader song={song} facts={parsed && !('errors' in parsed) ? [...tuning, parsed.score.artist] : []} isJam={isJam} onPrint={playable ? () => player.current?.print() : undefined} onTuner={playable ? () => openTuner.current?.() : undefined} />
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
        <Player onTuning={setTuning} playerRef={player} tunerRef={openTuner} key={`${id}-${params.get('at')}-${file.dataUpdatedAt}`} running={running} autoStart={autoStart} onFinished={next} onBack={back} song={details.data.song} saved={details.data.state} score={parsed.score} />
      ) : (
        <main className="score-sheet" aria-busy="true" />
      )}
    </div>
  )
}

const PANEL_NAMES: Record<Panel, string> = { speed: 'Speed', trainer: 'Speed trainer', tuner: 'Tuner', tracks: 'Tracks' }
/** For a song without strings. */
const STANDARD_TUNING = TUNINGS[0]![1].map(pitch)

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

/** Where the song is in its setlist, and how to move on. In a run, each song starts by itself. */
function useSetlistRun(song: Song | undefined) {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const setlistId = Number(params.get('setlist'))
  const setlist = useSetlists().data?.find(list => list.id === setlistId)
  const songs = useSongs().data
  const running = setlist !== undefined && params.has('play')

  // A song can be in a setlist twice, so the position is kept as well as the song.
  const given = Number(params.get('at') ?? -1)
  const at = setlist && song ? (setlist.songIds[given] === song.id ? given : setlist.songIds.indexOf(song.id)) : -1
  // Songs that cannot be played right now are skipped.
  const playable = (id: number) => songs?.some(other => other.id === id && !other.unavailable)
  const goTo = (position: number) => {
    const id = setlist?.songIds[position]
    if (at < 0 || id === undefined) return undefined
    return () => void navigate(`/songs/${id}?setlist=${setlistId}${running ? '&play=1' : ''}&at=${position}`, { replace: true })
  }

  return {
    setlist,
    running,
    at,
    previous: goTo(setlist?.songIds.slice(0, Math.max(at, 0)).findLastIndex(playable) ?? -1),
    next: goTo(setlist?.songIds.findIndex((id, position) => position > at && playable(id)) ?? -1),
  }
}

function EditButton({ song, query }: { song: Song; query: string }) {
  const navigate = useNavigate()
  const toast = useToast()
  const [asking, setAsking] = useState(false)
  const copy = useChange(api.saveCopy, added => {
    if (added.converted?.lost.length) toast(savedMessage(added))
    void navigate(`/songs/${added.song.id}/edit${query}`)
  })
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
  if (isDemo || !song.linked) return null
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

function PlayerHeader({ song, facts, isJam, onPrint, onTuner }: { song: Song | undefined; facts: string[]; isJam: boolean; onPrint: (() => void) | undefined; onTuner: (() => void) | undefined }) {
  const navigate = useNavigate()
  const toast = useToast()
  const favorite = useFavorite()
  const { openSettings } = usePopups()
  const { setlist, running, at, previous, next } = useSetlistRun(song)
  const query = setlist ? `?setlist=${setlist.id}` : ''
  const save = useChange(api.saveCopy, added => {
    toast(savedMessage(added))
    void navigate(`/songs/${added.song.id}${query}${running ? '&play=1' : ''}${at < 0 ? '' : `&at=${at}`}`, { replace: true })
  })

  return (
    <header className="topbar">
      <Link className="button" to={`/${query}`} aria-label="Back to library" title="Back to library">
        <Icon name="back" />
      </Link>
      <div className="grow">
        <h1 className="player-title">{song?.title}</h1>
        <small className="muted player-facts">{[...facts, setlist?.name ?? song?.sourceName].filter(Boolean).join(' · ')}</small>
      </div>
      {setlist && song && (
        <>
          <IconButton icon="back" label="Previous song" disabled={!previous} onClick={previous} />
          <IconButton icon="next" label="Next song" disabled={!next} onClick={next} />
        </>
      )}
      {song && (
        <>
          {isJam && (
            <Link className="button" to={`/jam/songs/${song.id}`} aria-label="Open in Jam" title="Open in Jam">
              <Icon name="loop" />
              <span className="wide-only">Open in Jam</span>
            </Link>
          )}
          {song.linked && !isDemo && (
            <button type="button" className="button" aria-label="Save to my library" title="Save to my library" disabled={save.isPending} onClick={() => save.mutate(song.id)}>
              <Icon name="save" />
              <span className="wide-only">Save</span>
            </button>
          )}
          <EditButton key={`edit-${song.id}`} song={song} query={query} />
          <IconButton
            icon="heart"
            label="Favorite"
            className={song.favorite ? 'active' : ''}
            aria-pressed={song.favorite}
            onClick={() => favorite.mutate(song)}
          />
          <IconButton icon="settings" label="Settings" onClick={openSettings} />
          <SongMenu key={`menu-${song.id}`} song={song} onPrint={onPrint} onTuner={onTuner} onDeleted={() => void navigate(`/${query}`)} />
        </>
      )}
    </header>
  )
}

interface PlayerProps {
  song: Song
  saved: PlayerState | null
  score: model.Score
  /** Move on when the song ends. */
  running: boolean
  /** Play as soon as the song is ready. */
  autoStart: boolean
  onFinished: (() => void) | undefined
  onBack(): void
  /** For the header, which is outside, to reach the player. */
  playerRef: RefObject<ScorePlayer | null>
  /** Opens the tuner, also for the header. */
  tunerRef: RefObject<(() => void) | null>
  /** What the header says about the shown track's strings. */
  onTuning(facts: string[]): void
}

function Player({ song, saved, score, running, autoStart, onFinished, onBack, playerRef, tunerRef, onTuning }: PlayerProps) {
  const toast = useToast()
  const scroller = useRef<HTMLElement>(null)
  const host = useRef<HTMLDivElement>(null)
  const [player, setPlayer] = useState<ScorePlayer | null>(null)
  const [ready, setReady] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [currentBar, setCurrentBar] = useState(0)
  const [panel, setPanel] = useState<Panel | null>(null)
  const [neckOpen, toggleNeck] = useNeckOpen()
  const [trainer, setTrainer] = useState<TrainerOptions>({ settings: DEFAULT_TRAINER, metronome: true, clickOnly: false })
  const [run, setRun] = useState<TrainerRun | null>(null)
  const training = run !== null
  useWakeLock(playing)
  const [state, change] = usePlayerState(song.id, fitState(saved, { bars: score.masterBars.length, tracks: score.tracks.length }))

  // A saved loop would keep a run on one song, so it waits until a loop is chosen again.
  const [loopHeld, setLoopHeld] = useState(running)
  const loop = loopHeld ? null : state.loop
  const changeLoop = useCallback(
    (next: PlayerState['loop']) => {
      setLoopHeld(false)
      change({ loop: next })
    },
    [change],
  )

  const onEvent = useEffectEvent((message: string) => toast(message))
  const onPassFinished = useEffectEvent(() => {
    setRun(current => current && finishPass(current))
    // A loop or the trainer repeats, so the song has not ended.
    if (running && !run && !loop) onFinished?.()
  })
  useEffect(() => {
    const next = new ScorePlayer(host.current!, scroller.current!, { titles: false })
    next.on('ready', () => setReady(true))
    next.on('playing', now => {
      setPlaying(now)
      // The microphone would hear the song.
      if (now) setPanel(open => (open === 'tuner' ? null : open))
    })
    next.on('bar', setCurrentBar)
    next.on('loop', changeLoop)
    next.on('passFinished', onPassFinished)
    next.on('error', onEvent)
    setPlayer(next)
    playerRef.current = next
    return () => {
      playerRef.current = null
      next.destroy()
      setPlayer(null)
      setReady(false)
      setPlaying(false)
      setCurrentBar(0)
      setRun(null)
    }
  }, [changeLoop, playerRef])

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
  useEffect(() => setLoop(loop), [player, loop])
  useEffect(() => player?.setClick(state.click || (training && trainer.metronome)), [player, state.click, training, trainer.metronome])
  useEffect(() => player?.setClickOnly(training && trainer.clickOnly), [player, training, trainer.clickOnly])
  useEffect(() => player?.setCountIn(state.countIn), [player, state.countIn])
  useEffect(() => player?.setTracks(state.tracks), [player, state.tracks])
  useEffect(() => player?.showScore(score), [player, score])
  const start = useEffectEvent(() => {
    if (autoStart) player?.play()
  })
  useEffect(() => {
    if (ready) start()
  }, [ready])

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
    if (loop || !player) return changeLoop(null)
    const bar = player.currentBar
    changeLoop({ startBar: bar, endBar: bar })
    toast(
      matchMedia('(pointer: coarse)').matches
        ? 'Looping this bar. To loop more, hold a bar on the score, then drag.'
        : 'Looping this bar. To loop more, drag across the score.',
    )
  }

  const speed = run?.speed ?? state.speed
  const togglePanel = (next: Panel) => setPanel(current => (current === next ? null : next))
  const openTuner = () => {
    player?.pause()
    // The menu keeps focus after it closes, and Space would open it again instead of playing.
    ;(document.activeElement as HTMLElement | null)?.blur()
    setPanel('tuner')
  }
  const toggleTuner = () => (panel === 'tuner' ? setPanel(null) : openTuner())
  useEffect(() => {
    tunerRef.current = openTuner
    return () => {
      tunerRef.current = null
    }
  })
  const strung = neckStaff(score, state.shownTracks)
  const strings = strung?.tuning ?? STANDARD_TUNING
  const capo = strung?.capo ?? 0
  const tuningKey = strings.join()
  useEffect(() => {
    const name = tuningName(strings)
    // The usual tuning goes without saying.
    const named = name === 'Standard' ? '' : name === 'Custom tuning' ? stringNames(strings).toReversed().join(' ') : name
    onTuning([named, capo ? `Capo ${capo}` : ''])
  }, [tuningKey, capo, onTuning])
  const lastBar = score.masterBars.length - 1
  const loopFrom = (ends: (bar: number) => BarRange) => {
    if (player) changeLoop(ends(player.currentBar))
  }
  const playerKeys: KeyMap = {
    Space: () => player?.playPause(),
    ArrowLeft: () => player?.seekBar(player.currentBar - 1),
    ArrowRight: () => player?.seekBar(player.currentBar + 1),
    '[': () => loopFrom(bar => withStart(loop, bar, lastBar)),
    ']': () => loopFrom(bar => withEnd(loop, bar)),
    l: toggleLoop,
    '-': () => changeSpeed(stepSpeed(speed, -1)),
    '+': () => changeSpeed(stepSpeed(speed, 1)),
    t: () => togglePanel('trainer'),
    m: () => change({ click: !state.click }),
    u: toggleTuner,
    v: () => togglePanel('tracks'),
    n: toggleNeck,
  }
  useKeys({
    Escape: () => {
      if (panel) setPanel(null)
      else onBack()
    },
    ...(ready ? playerKeys : {}),
  })

  return (
    <>
      <main className="score-sheet" ref={scroller}>
        <div className="score" ref={host} aria-label={`Score of ${song.title}`} role="img" />
      </main>
      {neckOpen && <PlayerNeck player={player} strung={strung !== undefined} />}
      <div className="panel-anchor">
        {panel && (
          <section className="panel" aria-label={PANEL_NAMES[panel]}>
            {panel === 'speed' && <SpeedPanel speed={run?.speed ?? state.speed} onChange={changeSpeed} />}
            {panel === 'trainer' && (
              <TrainerPanel
                options={trainer}
                run={run}
                hasLoop={loop !== null}
                onChange={setTrainer}
                onStart={startTraining}
                onStop={() => stopTraining(state.speed)}
              />
            )}
            {panel === 'tuner' && (
              <>
                <h2>Tuner</h2>
                <p>{tuningName(strings)}</p>
                <Suspense>
                  <Tuner key={strings.join()} strings={strings} capo={capo} />
                </Suspense>
              </>
            )}
            {panel === 'tracks' && <TracksPanel names={score.tracks.map(track => track.name)} state={state} onChange={change} />}
          </section>
        )}
      </div>
      <PlayerBar
        state={{ ...state, loop }}
        speed={speed}
        training={training}
        ready={ready}
        playing={playing}
        panel={panel}
        onPlay={() => player?.playPause()}
        onPanel={next => (next === 'tuner' ? toggleTuner() : togglePanel(next))}
        onLoop={toggleLoop}
        onClick={() => change({ click: !state.click })}
        neck={neckOpen}
        onNeck={toggleNeck}
        onSpeed={direction => changeSpeed(stepSpeed(speed, direction))}
        strip={
          <div className="strip-row">
            <BarStrip
              bars={score.masterBars.length}
              current={currentBar}
              loop={loop}
              disabled={!ready}
              onJump={bar => player?.seekBar(bar)}
              onLoop={changeLoop}
            />
            {loop && (
              <button type="button" className="button clear-loop" aria-label={`Stop looping ${describeLoop(loop)}`} title="Stop looping" onClick={toggleLoop}>
                ✕ <Key k="L" />
              </button>
            )}
          </div>
        }
      />
    </>
  )
}
