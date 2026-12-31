import '../player/player.css'
import './jam.css'
import type { model } from '@coderline/alphatab'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { Song } from '@tabrega/shared/api'
import { useEffect, useEffectEvent, useMemo, useRef, useState, type MouseEvent } from 'react'
import { Link, useBlocker, useNavigate, useParams } from 'react-router'
import { api, ApiFailure } from '../api.ts'
import { isDemo, NO_SAVING } from '../demo.ts'
import { readSongText } from '../editor/song-text.ts'
import { useKeys, type KeyMap } from '../keys.ts'
import { stepSpeed } from '../player/loop.ts'
import { parseTex } from '../player/parse-song.ts'
import { ScorePlayer } from '../player/score-player.ts'
import { useWakeLock } from '../player/wake-lock.ts'
import { refreshLibrary } from '../queries.ts'
import { ConfirmDialog, Dialog } from '../ui/Dialog.tsx'
import { Icon } from '../ui/Icon.tsx'
import { IconButton } from '../ui/IconButton.tsx'
import { usePopups } from '../ui/popups.tsx'
import { useToast } from '../ui/Toast.tsx'
import { STYLES, writeBacking } from './backing.ts'
import { Builder } from './Builder.tsx'
import { chordAt, isSameChart, nextChord, resolveBars, type Jam } from './chart.ts'
import { draftOf, readDraft, type Draft } from './draft.ts'
import { useHelpers } from './helpers.ts'
import { readJam, UNREADABLE, writeJam, type Notes } from './jam-file.ts'
import { HelperBar, JamBar, MixPanel, type Mix } from './JamBar.tsx'
import { Neck } from './Neck.tsx'
import { neckMarks, TUNINGS, type Layers } from './neck.ts'
import type { PartKind } from './parts.ts'
import { loadSounds } from './sounds.ts'
import { TheoryChart, TheoryDialog } from './TheoryChart.tsx'
import { noteName, role } from './theory.ts'
import { BUILT_IN } from './tracks.ts'

const BEATS = 4
const FULL_MIX: Mix = { drums: { mute: false, volume: 100 }, bass: { mute: false, volume: 100 }, chords: { mute: false, volume: 100 } }

export function BuiltInJam() {
  const { slug } = useParams()
  const track = BUILT_IN.find(track => track.slug === slug)
  if (track) return <JamScreen key={slug} initial={track.jam} />
  return (
    <main className="notice">
      <h1>There is no such jam</h1>
      <Link className="button primary" to="/jam">
        See all jams
      </Link>
    </main>
  )
}

const BLANK: Jam = { title: 'New jam', key: 9, scale: 'minor-pentatonic', style: 'shuffle', tempo: 80, bars: [['A7'], [], [], []] }

export const BlankJam = () => <JamScreen initial={BLANK} isNew />

export function SavedJam() {
  const id = Number(useParams().id)
  const details = useQuery({ queryKey: ['song', id], queryFn: () => api.song(id), staleTime: 0 })
  const file = useQuery({ queryKey: ['jam-file', id], queryFn: () => api.songFile(id), staleTime: Infinity, gcTime: 0 })
  const opened = useMemo(() => {
    const content = file.data && readSongText(file.data.bytes)
    const jam = content && readJam(content.text)
    if (!file.data || !content || !jam || 'problem' in jam) return null
    const parsed = parseTex(jam.notes)
    // The chart has to say what is heard, or the neck would show the wrong notes.
    if ('errors' in parsed || parsed.score.masterBars.length !== jam.jam.bars.length) return null
    return { jam: jam.jam, notes: jam, hash: file.data.hash, toFile: content.toFile }
  }, [file.data])
  const song = details.data?.song
  const problem = opened && song ? null : (details.error ?? file.error)

  if (problem) {
    return (
      <main className="notice">
        <h1>This jam could not be opened</h1>
        <p>{problem.message}</p>
        <Link className="button primary" to="/jam">
          See all jams
        </Link>
      </main>
    )
  }
  if (!song || !file.data) return <main className="jam" aria-busy="true" />
  if (opened) return <JamScreen key={`${id}-${file.dataUpdatedAt}`} initial={opened.jam} file={{ ...opened, song, reload: () => void file.refetch() }} />
  return (
    <main className="notice">
      <h1>{song.title}</h1>
      <p>{UNREADABLE.problem}</p>
      <Link className="button primary" to={`/songs/${id}`}>
        Play as a song
      </Link>
    </main>
  )
}

interface OpenedFile {
  song: Song
  notes: Notes & { edited: boolean }
  hash: string
  toFile(text: string): string
  reload(): void
}

interface Stored {
  jam: Jam
  file: { id: number; hash: string; toFile(text: string): string } | null
}

interface ScreenProps {
  initial: Jam
  /** Opens in the builder. */
  isNew?: boolean
  file?: OpenedFile
}

function JamScreen({ initial, isNew = false, file }: ScreenProps) {
  const navigate = useNavigate()
  const { openSettings } = usePopups()
  const [jam, setJam] = useState(initial)
  const [helpers, changeHelpers] = useHelpers()
  const [mixOpen, setMixOpen] = useState(false)
  const [chartOpen, setChartOpen] = useState(false)
  const [draft, setDraft] = useState<Draft | null>(isNew ? draftOf(initial) : null)
  const [untouched, setUntouched] = useState(isNew)
  // The notes from the file, until the chart changes and they are written again.
  const [kept, setKept] = useState(file?.notes ?? null)
  /** The jam as last saved, and its file. A linked jam belongs to someone else, so saving makes a copy. */
  const [stored, setStored] = useState<Stored>({
    jam: initial,
    file: file?.song.editable ? { id: file.song.id, hash: file.hash, toFile: file.toFile } : null,
  })
  const [saving, setSaving] = useState(false)
  const [asking, setAsking] = useState<{ next: Jam; andSave: boolean } | null>(null)
  const [conflict, setConflict] = useState(false)
  const leaving = useRef(false)
  const shown = useRef(false)
  useEffect(() => {
    shown.current = true
    return () => void (shown.current = false)
  }, [])
  const toast = useToast()
  const client = useQueryClient()
  const backing = useMemo(() => {
    const written = writeBacking(jam)
    return { text: kept?.notes ?? written.text, kinds: written.kinds }
  }, [jam, kept])
  const score = useMemo(() => {
    const parsed = parseTex(backing.text)
    if ('errors' in parsed) throw new Error(parsed.errors[0]?.message)
    return parsed.score
  }, [backing.text])
  const band = useBand(score, backing.kinds)
  const { player, ready } = band
  useWakeLock(band.playing)

  const bars = useMemo(() => resolveBars(jam), [jam])
  // A shorter jam is drawn once before the player is back at its start.
  const at = band.at.bar < bars.length ? band.at : { bar: 0, beat: 0 }
  const chord = chordAt(bars, at.bar, at.beat)
  const next = nextChord(bars, at.bar, at.beat)
  const soon = next && next.beats <= BEATS ? next.chord : null
  const marks = useMemo(
    () => neckMarks({ tuning: helpers.tuning, key: jam.key, scale: jam.scale, chord, next: soon, layers: helpers.layers }),
    [helpers.tuning, helpers.layers, jam.key, jam.scale, chord, next?.chord, next && next.beats <= BEATS],
  )

  const toggleLayer = (layer: keyof Layers) => changeHelpers({ layers: { ...helpers.layers, [layer]: !helpers.layers[layer] } })
  const read = draft && readDraft(draft)
  const edit = () => {
    player?.pause()
    setMixOpen(false)
    setDraft(draftOf(jam))
  }
  const cancel = () => (untouched ? void navigate('/jam') : setDraft(null))
  const isChanged = draft !== null && JSON.stringify(draft) !== JSON.stringify(draftOf(jam))
  /** What the screen holds now, or null while the builder has mistakes. */
  const current = !read ? jam : 'jam' in read ? read.jam : null

  const change = (next: Jam, andSave: boolean) => {
    const notes = isSameChart(next, jam) ? kept : null
    if (!isSameChart(next, jam)) band.resetSpeed()
    setAsking(null)
    setJam(next)
    setKept(notes)
    setDraft(null)
    setUntouched(false)
    if (andSave) void save(next, notes)
  }
  /** Notes someone wrote by hand are never replaced without asking. */
  const requestChange = (andSave: boolean) => {
    if (!current || (andSave && saving)) return
    if (kept?.edited && !isSameChart(current, jam)) setAsking({ next: current, andSave })
    else change(current, andSave)
  }

  const hasNews = isChanged || jam.scale !== stored.jam.scale || !isSameChart(jam, stored.jam)
  async function save(next: Jam, notes: Notes | null, asNew = false) {
    setSaving(true)
    try {
      const text = writeJam(next, notes ?? undefined)
      if (stored.file && !asNew) {
        const { hash } = await api.saveText(stored.file.id, stored.file.toFile(text), stored.file.hash)
        setStored({ jam: next, file: { ...stored.file, hash } })
      } else {
        const [result] = (await api.upload([new File([text], 'jam.atex')])).results
        if (!result || result.error) throw new Error(result?.error?.message ?? 'The jam could not be saved.')
        const { id } = result.song
        const { hash } = await api.songFile(id)
        setStored({ jam: next, file: { id, hash, toFile: text => text } })
        setConflict(false)
        // Going there with the router would open the jam afresh, and stop the music.
        if (shown.current) history.replaceState(history.state, '', `/jam/songs/${id}`)
      }
      toast('Saved')
      void refreshLibrary(client)
    } catch (error) {
      if (error instanceof ApiFailure && error.code === 'changed-on-disk') setConflict(true)
      else toast((error as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const loadFromDisk = () => {
    if (file && file.song.id === stored.file?.id) return file.reload()
    leaving.current = true
    void navigate(`/jam/songs/${stored.file!.id}`, { replace: true })
  }

  // Trying out scales is part of playing, so a scale alone is not worth a question.
  const unsaved = isChanged || !isSameChart(jam, stored.jam)
  const blocker = useBlocker(({ currentLocation, nextLocation }) => unsaved && !leaving.current && currentLocation.pathname !== nextLocation.pathname)
  useEffect(() => {
    if (!unsaved) return
    const ask = (event: BeforeUnloadEvent) => event.preventDefault()
    addEventListener('beforeunload', ask)
    return () => removeEventListener('beforeunload', ask)
  }, [unsaved])

  const playingKeys: KeyMap = {
    Escape: () => {
      if (mixOpen) setMixOpen(false)
      else void navigate('/jam')
    },
    1: () => toggleLayer('scale'),
    2: () => toggleLayer('chord'),
    3: () => toggleLayer('next'),
    4: () => changeHelpers({ chartOn: !helpers.chartOn }),
    '-': () => band.changeSpeed(-1),
    '+': () => band.changeSpeed(1),
    m: () => band.setClick(!band.click),
    v: () => setMixOpen(open => !open),
    ...(ready && {
      Space: () => player?.playPause(),
      ArrowLeft: () => player?.seekBar(player.currentBar - 1),
      ArrowRight: () => player?.seekBar(player.currentBar + 1),
    }),
  }
  // What was typed is not thrown away by a stray key.
  useKeys(draft ? { Escape: () => (isChanged ? false : cancel()) } : playingKeys)

  return (
    <div className="page">
      <header className="topbar">
        <Link className="button" to="/jam" aria-label="Back to the jams" title="Back to the jams">
          <Icon name="back" />
        </Link>
        <div className="grow">
          <h1 className="player-title">{draft ? draft.title : jam.title}</h1>
          <small className="muted">{STYLES[(draft ?? jam).style].name}</small>
        </div>
        {!draft && (
          <button type="button" className="button" aria-label="Edit jam" title="Edit jam" onClick={edit}>
            <Icon name="edit" />
            <span className="wide-only">Edit jam</span>
          </button>
        )}
        <button type="button" className="button" aria-label="Save" title={isDemo ? NO_SAVING : 'Save'} disabled={isDemo || !current || saving || (stored.file !== null && !hasNews)} onClick={() => requestChange(true)}>
          <Icon name="save" />
          <span className="wide-only">Save</span>
        </button>
        <IconButton icon="settings" label="Settings" onClick={openSettings} />
      </header>
      {draft ? (
        <Builder draft={draft} problems={read && 'problems' in read ? read.problems : null} onChange={setDraft} />
      ) : (
        <main className="jam" onMouseDown={keepFocus}>
          <div className="jam-head">
            {helpers.chartOn && (
              <div className="jam-theory">
                <TheoryChart chart={helpers.chart} jam={jam} bars={bars} chord={chord} next={soon} />
                <IconButton icon="expand" label="Larger chart" onClick={() => setChartOpen(true)} />
              </div>
            )}
            <div className="jam-now">
              <div className="jam-chords">
                <h2>{chord.name}</h2>
                {next && (
                  <p>
                    <span>{next.chord.name}</span> <small className="muted">{whenIs(at.beat, next.beats)}</small>
                  </p>
                )}
              </div>
              <div className="jam-beats" aria-hidden="true">
                {Array.from({ length: BEATS }, (_, beat) => (
                  <i key={beat} className={band.playing && beat === at.beat ? 'on' : ''} />
                ))}
              </div>
            </div>
          </div>
          <Neck
            marks={marks}
            strings={TUNINGS[helpers.tuning].strings}
            position={helpers.position}
            label={helpers.label}
            nameOf={note => noteName(note, jam.key, jam.scale, chord)}
            roleOf={note => role(note, helpers.layers.chord ? chord.root : jam.key)}
          />
          <Legend layers={helpers.layers} />
          <ol className="jam-bars">
            {bars.map((chords, index) => {
              const names = chords.map(({ name }) => name).join(' ')
              return (
                <li key={index}>
                  <button type="button" aria-label={`Bar ${index + 1}, ${names}`} aria-current={index === at.bar} disabled={!ready} onClick={() => player?.seekBar(index)}>
                    {names}
                  </button>
                </li>
              )
            })}
          </ol>
          <HelperBar jam={jam} helpers={helpers} onHelpers={changeHelpers} onScale={scale => setJam({ ...jam, scale })} />
          {band.problem && (
            <div className="problem jam-problem" role="alert">
              <span className="grow">{band.problem}</span>
              <button type="button" className="button outline" onClick={band.retry}>
                Try again
              </button>
            </div>
          )}
        </main>
      )}
      {/* alphaTab positions its own element, so another one has to move it away. */}
      <div className="jam-score" aria-hidden="true">
        <div ref={band.host} />
      </div>
      {draft ? (
        <div className="player-bar builder-bar">
          <button type="button" className="button outline" onClick={cancel}>
            Cancel
          </button>
          <button type="button" className="button primary" disabled={!current} onClick={() => requestChange(false)}>
            Jam
          </button>
        </div>
      ) : (
        <>
          <div className="panel-anchor">{mixOpen && <MixPanel mix={band.mix} countIn={band.countIn} onMix={band.setMix} onCountIn={band.setCountIn} />}</div>
          <JamBar
            ready={ready}
            waiting={ready || band.problem ? null : `Loading sounds ${Math.round(band.progress * 100)}%`}
            playing={band.playing}
            tempo={Math.round((jam.tempo * band.speed) / 100)}
            click={band.click}
            mixOpen={mixOpen}
            onPlay={() => player?.playPause()}
            onSpeed={band.changeSpeed}
            onClick={() => band.setClick(!band.click)}
            onMix={() => setMixOpen(open => !open)}
          />
        </>
      )}
      {chartOpen && (
        <TheoryDialog
          chart={helpers.chart}
          jam={jam}
          bars={bars}
          chord={chord}
          next={soon}
          onChart={chart => changeHelpers({ chart })}
          onPlay={() => player?.playPause()}
          onClose={() => setChartOpen(false)}
        />
      )}
      {asking && (
        <ConfirmDialog title="Replace the notes?" action="Replace notes" danger onConfirm={() => change(asking.next, asking.andSave)} onClose={() => setAsking(null)}>
          This jam's notes were edited by hand. Changing the chart replaces them.
        </ConfirmDialog>
      )}
      {conflict && (
        <Dialog title="This jam changed on disk" onClose={() => setConflict(false)}>
          <p>Someone or something else changed this file since you opened it. Nothing has been overwritten.</p>
          <div className="actions">
            <button type="button" className="button outline" onClick={loadFromDisk}>
              Load the version on disk
            </button>
            <button type="button" className="button primary" disabled={saving} onClick={() => void save(jam, kept, true)}>
              Save as new jam
            </button>
          </div>
        </Dialog>
      )}
      {blocker.state === 'blocked' && (
        <ConfirmDialog title="Leave without saving?" action="Discard changes" danger onConfirm={() => blocker.proceed()} onClose={() => blocker.reset()}>
          Your changes to this jam will be lost.
        </ConfirmDialog>
      )}
    </div>
  )
}

/** A click must not leave focus behind, or Space would press that control again instead of playing. Menus need the click. */
function keepFocus(event: MouseEvent): void {
  if ((event.target as HTMLElement).closest('button')) event.preventDefault()
}

function whenIs(beat: number, beats: number): string {
  const bars = Math.floor((beat + beats) / BEATS)
  return bars === 0 ? 'in this bar' : bars === 1 ? 'next bar' : `in ${bars} bars`
}

function Legend({ layers }: { layers: Layers }) {
  const entry = (kind: string, text: string) => (
    <li>
      <i data-mark={kind} /> {text}
    </li>
  )
  return (
    <ul className="jam-legend">
      {(layers.scale || layers.chord) && entry('root', layers.chord ? 'Root of this chord' : 'Root of the key')}
      {layers.chord && entry('chord', 'Chord notes')}
      {layers.scale && entry('scale', 'Scale notes')}
      {layers.next && entry('next', 'One fret away in the next chord')}
    </ul>
  )
}

/** Plays a backing track round and round, with the sounds that belong to jams. */
function useBand(score: model.Score, kinds: PartKind[]) {
  const toast = useToast()
  const host = useRef<HTMLDivElement>(null)
  const [player, setPlayer] = useState<ScorePlayer | null>(null)
  const [ready, setReady] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [at, setAt] = useState({ bar: 0, beat: 0 })
  const [speed, setSpeed] = useState(100)
  const [click, setClick] = useState(false)
  const [countIn, setCountIn] = useState(true)
  const [mix, setMix] = useState(FULL_MIX)
  const [progress, setProgress] = useState(0)
  const [problem, setProblem] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  const onError = useEffectEvent((message: string) => toast(message))
  useEffect(() => {
    const next = new ScorePlayer(host.current!, host.current!, { ownSounds: true })
    next.on('ready', () => setReady(true))
    next.on('playing', setPlaying)
    next.on('beat', (bar, beat) => setAt({ bar, beat }))
    next.on('error', onError)
    setPlayer(next)
    return () => {
      next.destroy()
      setPlayer(null)
      setReady(false)
      setPlaying(false)
      setAt({ bar: 0, beat: 0 })
    }
  }, [])

  useEffect(() => {
    if (!player) return
    const abort = new AbortController()
    setProblem(null)
    setProgress(0)
    loadSounds(setProgress, abort.signal, attempt > 0).then(
      bytes => {
        if (!abort.signal.aborted) player.loadSounds(bytes)
      },
      (error: Error) => {
        if (!abort.signal.aborted) setProblem(error.message)
      },
    )
    return () => abort.abort()
  }, [player, attempt])

  useEffect(() => {
    setAt({ bar: 0, beat: 0 })
    player?.setLoop(null)
    player?.showScore(score)
    player?.setLoop({ startBar: 0, endBar: score.masterBars.length - 1 })
  }, [player, score])
  useEffect(() => player?.setTracks(kinds.map(kind => ({ ...mix[kind], solo: false }))), [player, kinds, mix])
  useEffect(() => player?.setSpeed(speed), [player, speed])
  useEffect(() => player?.setClick(click), [player, click])
  useEffect(() => player?.setCountIn(countIn), [player, countIn])

  return {
    host, player, ready, playing, at, speed, click, countIn, mix, progress, problem,
    setClick, setCountIn, setMix,
    changeSpeed: (direction: 1 | -1) => setSpeed(speed => stepSpeed(speed, direction)),
    resetSpeed: () => setSpeed(100),
    retry: () => setAttempt(attempt => attempt + 1),
  }
}
