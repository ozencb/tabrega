import '../player/player.css'
import './editor.css'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { DEFAULT_PLAYER_STATE, type PlayerState, type Song } from '@tabrega/shared/api'
import { useEffect, useEffectEvent, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { Link, useBlocker, useNavigate, useParams, useSearchParams } from 'react-router'
import { api, ApiFailure } from '../api.ts'
import { isDemo, NO_SAVING } from '../demo.ts'
import { parseTex, type TextError } from '../player/parse-song.ts'
import { PlayerBar } from '../player/PlayerBar.tsx'
import { ScorePlayer } from '../player/score-player.ts'
import { SpeedPanel } from '../player/SpeedPanel.tsx'
import { refreshLibrary } from '../queries.ts'
import { ConfirmDialog, Dialog } from '../ui/Dialog.tsx'
import { Icon } from '../ui/Icon.tsx'
import { IconButton } from '../ui/IconButton.tsx'
import { useToast } from '../ui/Toast.tsx'
import { EditorTools, type EditorActions } from './EditorTools.tsx'
import * as edit from './song-edit.ts'
import { openSong, run, type Cell, type CopiedBar, type Effect, type EditResult, type SongDoc } from './song-edit.ts'
import { readSongText, type SongText } from './song-text.ts'
import { SongSettings } from './SongSettings.tsx'
import { TextPane, type TextChange, type TextHandle } from './TextPane.tsx'

const PARSE_DELAY_MS = 300
/** Digits typed this soon after each other make one fret number. */
const DIGIT_PAUSE_MS = 900
const SHOW_TEXT_KEY = 'editor-text'
/** Where the header has room for the track and the cursor's place too. */
const roomy = matchMedia('(min-width: 1100px)')
function watchRoom(changed: () => void) {
  roomy.addEventListener('change', changed)
  return () => roomy.removeEventListener('change', changed)
}
const START: Cell = { track: 0, staff: 0, bar: 0, voice: 0, beat: 0, string: 1 }
const EFFECT_KEYS: Record<string, Effect> = { t: 'tie', h: 'hammer', s: 'slide', v: 'vibrato', p: 'palmMute' }

interface Reading {
  text: string
  /** The last song without mistakes, which the score keeps showing. */
  doc: SongDoc | null
  errors: TextError[]
  /** Why clicking is paused, if it is. */
  paused: string | null
}

function read(text: string, before: SongDoc | null): Reading {
  const doc = openSong(text)
  if ('score' in doc) return { text, doc, errors: [], paused: null }
  const parsed = parseTex(text)
  return { text, doc: before, errors: 'errors' in parsed ? parsed.errors : [], paused: doc.reason }
}

const beatsIn = (doc: SongDoc, at: Cell) => doc.score.tracks[at.track]?.staves[at.staff]?.bars[at.bar]?.voices[at.voice]?.beats ?? []

/** Moves a place to the nearest one that exists. */
function fit(doc: SongDoc, at: Cell): Cell {
  const track = Math.min(at.track, doc.score.tracks.length - 1)
  const staves = doc.score.tracks[track]!.staves
  const staff = Math.min(at.staff, staves.length - 1)
  const bar = Math.min(at.bar, staves[staff]!.bars.length - 1)
  const voice = Math.min(at.voice, staves[staff]!.bars[bar]!.voices.length - 1)
  const beat = Math.max(0, Math.min(at.beat, beatsIn(doc, { ...at, track, staff, bar, voice }).length - 1))
  return { track, staff, bar, voice, beat, string: Math.min(Math.max(at.string, 1), Math.max(1, staves[staff]!.tuning.length)) }
}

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
  const pane = useRef<TextHandle>(null)

  const [text, setText] = useState(content.text)
  const [reading, setReading] = useState(() => read(content.text, null))
  const [steps, setSteps] = useState({ canUndo: false, canRedo: false })
  const [saved, setSaved] = useState({ text: content.text, hash })
  const [saving, setSaving] = useState(false)
  const [conflict, setConflict] = useState(false)
  const [showText, setShowText] = useState(() => localStorage.getItem(SHOW_TEXT_KEY) === 'true')
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [chosen, setChosen] = useState(START)
  const [copied, setCopied] = useState<CopiedBar | null>(null)
  const lastDigit = useRef({ place: '', value: 0, time: 0 })
  const leaving = useRef(false)

  const { doc, errors, paused } = reading
  const cell = useMemo(() => (doc ? fit(doc, chosen) : chosen), [doc, chosen])
  const dirty = text !== saved.text

  const wide = useSyncExternalStore(watchRoom, () => roomy.matches)

  const latest = useRef(reading)
  const update = (next: Reading) => {
    latest.current = next
    setReading(next)
  }

  function changed(change: TextChange) {
    setText(change.text)
    setSteps(change)
    if (!change.typed && change.text !== latest.current.text) update(read(change.text, latest.current.doc))
  }
  // Typing by hand is read after a short pause, clicks and undo right away.
  useEffect(() => {
    if (text === latest.current.text) return
    const timer = setTimeout(() => update(read(text, latest.current.doc)), PARSE_DELAY_MS)
    return () => clearTimeout(timer)
  }, [text])

  /** Runs one editing action. Returns whether it worked. */
  function perform(action: (doc: SongDoc) => EditResult): boolean {
    const now = latest.current
    if (!now.doc || now.paused || now.text !== now.doc.text) return false
    const result = run(now.doc, action(now.doc))
    if ('problem' in result) {
      toast(result.problem)
      return false
    }
    update({ text: result.text, doc: result.doc, errors: [], paused: null })
    pane.current?.replace(result.text)
    if (result.select) setChosen(fit(result.doc, result.select))
    return true
  }

  function typeDigit(digit: number) {
    if (!doc || isDrums) return
    const place = JSON.stringify(cell)
    const last = lastDigit.current
    const time = performance.now()
    const together = last.value * 10 + digit
    const value = last.place === place && time - last.time < DIGIT_PAUSE_MS && last.value > 0 && together <= 30 ? together : digit
    if (perform(song => edit.setFret(song, cell, value))) lastDigit.current = { place, value, time }
  }

  function clear() {
    if (isDrums) perform(song => edit.setRest(song, cell))
    else perform(song => edit.clearNote(song, cell))
  }

  function moveBeat(step: 1 | -1) {
    if (!doc) return
    const beats = beatsIn(doc, cell)
    const beat = cell.beat + step
    if (beat >= 0 && beat < beats.length) return setChosen({ ...cell, beat })
    if (step === -1) {
      if (cell.bar === 0) return
      const bar = { ...cell, bar: cell.bar - 1 }
      return setChosen({ ...bar, beat: Math.max(0, beatsIn(doc, bar).length - 1) })
    }
    // After a note, moving on makes room for the next one, so a melody can be typed without other keys.
    const current = beats[cell.beat]
    const isNote = !paused && current && !current.isRest
    if (isNote && problems.some(problem => problem.bar === cell.bar && problem.beats < 0)) {
      perform(song => edit.insertBeat(song, cell))
    } else if (cell.bar < doc.score.masterBars.length - 1) {
      setChosen({ ...cell, bar: cell.bar + 1, beat: 0 })
    } else if (isNote && perform(song => edit.insertBar(song, cell.bar, `r.${current.duration}`))) {
      setChosen({ ...cell, bar: cell.bar + 1, beat: 0 })
    }
  }

  function moveString(step: 1 | -1) {
    if (doc) setChosen(fit(doc, { ...cell, string: cell.string + step }))
  }

  const actions: EditorActions = {
    length: duration => perform(song => edit.setDuration(song, cell, duration)),
    dot: () => perform(song => edit.toggleDot(song, cell)),
    triplet: () => perform(song => edit.toggleTriplet(song, cell)),
    rest: () => perform(song => edit.setRest(song, cell)),
    effect: effect => perform(song => edit.toggleEffect(song, cell, effect)),
    drum: sound => perform(song => edit.toggleDrum(song, cell, sound)),
    fret: typeDigit,
    clear,
    addBeat: () => perform(song => edit.insertBeat(song, cell)),
    deleteBeat: () => perform(song => edit.deleteBeat(song, cell)),
    addBar: () => {
      if (perform(song => edit.insertBar(song, cell.bar))) setChosen({ ...cell, bar: cell.bar + 1, beat: 0 })
    },
    deleteBar: () => perform(song => edit.deleteBar(song, cell.bar)),
    copyBar: () => {
      if (!doc) return
      setCopied(edit.copyBar(doc, cell.bar))
      toast(`Copied bar ${cell.bar + 1}`)
    },
    pasteBar: () => {
      if (copied && perform(song => edit.pasteBar(song, cell.bar, copied))) setChosen({ ...cell, bar: cell.bar + 1, beat: 0 })
    },
  }

  const track = doc?.score.tracks[cell.track]
  const isDrums = track?.staves[cell.staff]?.isPercussion ?? false
  const beat = doc ? beatsIn(doc, cell)[cell.beat] : undefined
  const problems = useMemo(() => (doc ? edit.barProblems(doc, cell.track) : []), [doc, cell.track])
  const problem = problems.find(({ bar }) => bar === cell.bar) ?? problems[0]

  function toggleText() {
    localStorage.setItem(SHOW_TEXT_KEY, String(!showText))
    setShowText(!showText)
  }

  /** Returns whether the key was used. */
  const onKey = useEffectEvent((event: KeyboardEvent): boolean => {
    const command = event.ctrlKey || event.metaKey
    const key = event.key.toLowerCase()
    if (command) {
      if (key === 's') void save()
      else if (key === 'z') event.shiftKey ? pane.current?.redo() : pane.current?.undo()
      else if (key === 'y') pane.current?.redo()
      else if (key === 'c' && !getSelection()?.toString()) actions.copyBar()
      else if (key === 'v') actions.pasteBar()
      else return false
      return true
    }
    if (event.altKey) return false
    if (/^\d$/.test(key)) typeDigit(Number(key))
    else if (key === 'arrowright') moveBeat(1)
    else if (key === 'arrowleft') moveBeat(-1)
    else if (key === 'arrowdown') moveString(1)
    else if (key === 'arrowup') moveString(-1)
    else if (key === 'delete' || key === 'backspace') event.shiftKey ? actions.deleteBeat() : clear()
    else if (key === 'enter') actions.addBeat()
    else if (key === 'r') actions.rest()
    else if (key === '.') actions.dot()
    else if (EFFECT_KEYS[key] && !isDrums) actions.effect(EFFECT_KEYS[key])
    else return false
    return true
  })
  useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement
      if (target.closest('.text-pane, dialog, [popover], input, select, .panel')) return
      if (target.closest('button, a') && (event.key === 'Enter' || event.key === ' ')) return
      if (onKey(event)) event.preventDefault()
    }
    addEventListener('keydown', listener)
    return () => removeEventListener('keydown', listener)
  }, [])

  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && !leaving.current && currentLocation.pathname !== nextLocation.pathname)
  useEffect(() => {
    if (!dirty) return
    const ask = (event: BeforeUnloadEvent) => event.preventDefault()
    addEventListener('beforeunload', ask)
    return () => removeEventListener('beforeunload', ask)
  }, [dirty])

  async function save() {
    if (isDemo) return toast(NO_SAVING)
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

  const status = (
    <div className="editor-status">
      {doc && (
        <select className="track-select" aria-label="Track shown" value={cell.track} onChange={event => setChosen(fit(doc, { ...cell, track: Number(event.target.value), staff: 0 }))}>
          {doc.score.tracks.map(({ name }, index) => (
            <option key={index} value={index}>
              {name || `Track ${index + 1}`}
            </option>
          ))}
        </select>
      )}
      <button type="button" className="button outline" disabled={!doc || paused !== null} onClick={() => setSettingsOpen(true)}>
        Song settings
      </button>
      <span role="status" aria-label="Selected place" className="muted">
        {`Bar ${cell.bar + 1}, beat ${cell.beat + 1}${isDrums ? '' : `, string ${cell.string}`}`}
      </span>
      {problem && !paused && (
        <span className="bar-problem">
          Bar {problem.bar + 1} is {Math.abs(problem.beats)} {Math.abs(problem.beats) === 1 ? 'beat' : 'beats'} {problem.beats < 0 ? 'short' : 'too long'}
        </span>
      )}
    </div>
  )

  return (
    <div className="page">
      <header className="topbar">
        <Link className="button" to={`/songs/${song.id}?${params}`} aria-label="Back to player" title="Back to player">
          <Icon name="back" />
        </Link>
        <div className="grow">
          <h1 className="player-title">
            <span className="edit-word">Edit </span>
            {doc?.score.title || song.title}
          </h1>
          <small className="muted">{isDemo ? 'Saving is off' : dirty ? 'Unsaved changes' : 'All changes saved'}</small>
        </div>
        {wide && status}
        <IconButton icon="undo" label="Undo" disabled={!steps.canUndo} onClick={() => pane.current?.undo()} />
        <IconButton icon="redo" label="Redo" disabled={!steps.canRedo} onClick={() => pane.current?.redo()} />
        <button type="button" className="button toggle" aria-pressed={showText} onClick={toggleText}>
          Text
        </button>
        <button type="button" className="button primary" title={isDemo ? NO_SAVING : undefined} disabled={isDemo || !dirty || saving} onClick={() => void save()}>
          Save
        </button>
      </header>
      <main className={`split ${showText ? '' : 'no-text'}`}>
        <section className="source" aria-label="Text">
          <TextPane ref={pane} initial={content.text} errors={errors} visible={showText} onChange={changed} onSave={() => void save()} />
          <div className={`problems ${errors.length ? 'bad' : ''}`} role="log" aria-label="Problems">
            {errors.length === 0 && 'No errors. The score updates as you type.'}
            {errors.slice(0, 20).map((error, index) => (
              <div key={index}>
                Line {error.line}, column {error.column}: {error.message}
              </div>
            ))}
          </div>
        </section>
        <div className="score-side">
          {!wide && status}
          {paused && (
            <div className="paused" role="alert">
              <span className="grow">{paused}</span>
              {!showText && (
                <button type="button" className="button outline" onClick={toggleText}>
                  Show text
                </button>
              )}
            </div>
          )}
          <Preview doc={doc} cell={cell} problems={paused ? [] : problems.map(({ bar }) => bar)} onPick={setChosen}>
            <EditorTools
              enabled={doc !== null && paused === null}
              isDrums={isDrums}
              duration={beat?.duration ?? null}
              dotted={(beat?.dots ?? 0) > 0}
              triplet={(beat?.tupletNumerator ?? 0) > 1}
              isRest={beat?.isRest ?? false}
              effects={doc ? edit.effectsAt(doc, cell) : []}
              drums={doc && isDrums ? edit.drumsAt(doc, cell) : []}
              canPaste={copied !== null}
              actions={actions}
            />
          </Preview>
        </div>
      </main>

      {settingsOpen && doc && <SongSettings doc={doc} apply={perform} onClose={() => setSettingsOpen(false)} />}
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

interface PreviewProps {
  doc: SongDoc | null
  cell: Cell
  problems: number[]
  onPick(cell: Cell): void
  children: ReactNode
}

/** The score with its selection, the editing tools, and playback. */
function Preview({ doc, cell, problems, onPick, children }: PreviewProps) {
  const scroller = useRef<HTMLElement>(null)
  const host = useRef<HTMLDivElement>(null)
  const [player, setPlayer] = useState<ScorePlayer | null>(null)
  const [ready, setReady] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [speedOpen, setSpeedOpen] = useState(false)
  const [state, setState] = useState<PlayerState>(DEFAULT_PLAYER_STATE)
  const change = (part: Partial<PlayerState>) => setState(current => ({ ...current, ...part }))

  const pick = useEffectEvent((place: Omit<Cell, 'string'>, string: number | null) => onPick({ ...place, string: string ?? cell.string }))
  useEffect(() => {
    const next = new ScorePlayer(host.current!, scroller.current!)
    next.on('ready', () => setReady(true))
    next.on('playing', setPlaying)
    next.on('loop', loop => change({ loop }))
    next.on('pick', (beat, string) => {
      const { bar } = beat.voice
      pick({ track: bar.staff.track.index, staff: bar.staff.index, bar: bar.index, voice: beat.voice.index, beat: beat.index }, string)
    })
    setPlayer(next)
    return () => {
      next.destroy()
      setPlayer(null)
      setReady(false)
      setPlaying(false)
    }
  }, [])

  useEffect(() => player?.showTracks([cell.track]), [player, cell.track])
  useEffect(() => {
    if (!doc || !player) return
    player.pause()
    player.showScore(doc.score)
  }, [player, doc])
  useEffect(() => player?.markBars(problems), [player, problems])
  useEffect(() => {
    player?.showPlace(cell)
    player?.revealPlace()
  }, [player, cell])
  useEffect(() => player?.setSpeed(state.speed), [player, state.speed])
  useEffect(() => player?.setLoop(state.loop), [player, state.loop])
  useEffect(() => player?.setClick(state.click), [player, state.click])

  const toggleLoop = () => change({ loop: state.loop ? null : { startBar: cell.bar, endBar: cell.bar } })
  const togglePlay = () => (playing ? player?.pause() : player?.playFrom(cell))

  const onKey = useEffectEvent((event: KeyboardEvent) => {
    const target = event.target as HTMLElement
    if (!ready || event.ctrlKey || event.metaKey || event.altKey || target.closest('.text-pane, dialog, [popover], input, select')) return
    if (event.code === 'Space' && !target.closest('button, a')) {
      event.preventDefault()
      togglePlay()
    } else if (event.key.toLowerCase() === 'l') toggleLoop()
    else if (event.key === 'Escape') setSpeedOpen(false)
  })
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKey(event)
    addEventListener('keydown', listener)
    return () => removeEventListener('keydown', listener)
  }, [])

  return (
    <>
      <section className="score-sheet" ref={scroller} aria-label="Score">
        <div className="score" ref={host} />
      </section>
      {children}
      <div className="panel-anchor">
        {speedOpen && (
          <section className="panel" aria-label="Speed">
            <SpeedPanel speed={state.speed} onChange={speed => change({ speed })} />
          </section>
        )}
      </div>
      <PlayerBar
        compact
        state={state}
        speed={state.speed}
        training={false}
        ready={ready}
        playing={playing}
        panel={speedOpen ? 'speed' : null}
        onPlay={togglePlay}
        onPanel={() => setSpeedOpen(!speedOpen)}
        onLoop={toggleLoop}
        onClick={() => change({ click: !state.click })}
      />
    </>
  )
}
