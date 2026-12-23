import '../player/player.css'
import './jam.css'
import type { model } from '@coderline/alphatab'
import { useEffect, useEffectEvent, useMemo, useRef, useState, type MouseEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useKeys, type KeyMap } from '../keys.ts'
import { stepSpeed } from '../player/loop.ts'
import { parseTex } from '../player/parse-song.ts'
import { ScorePlayer } from '../player/score-player.ts'
import { Icon } from '../ui/Icon.tsx'
import { IconButton } from '../ui/IconButton.tsx'
import { usePopups } from '../ui/popups.tsx'
import { useToast } from '../ui/Toast.tsx'
import { STYLES, writeBacking } from './backing.ts'
import { Builder } from './Builder.tsx'
import { chordAt, nextChord, resolveBars, type Jam } from './chart.ts'
import { draftOf, readDraft, type Draft } from './draft.ts'
import { useHelpers } from './helpers.ts'
import { HelperBar, JamBar, MixPanel, type Mix } from './JamBar.tsx'
import { Neck } from './Neck.tsx'
import { neckMarks, type Layers } from './neck.ts'
import type { PartKind } from './parts.ts'
import { loadSounds } from './sounds.ts'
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

/** A new jam opens in the builder. */
function JamScreen({ initial, isNew = false }: { initial: Jam; isNew?: boolean }) {
  const navigate = useNavigate()
  const { openSettings } = usePopups()
  const [jam, setJam] = useState(initial)
  const [helpers, changeHelpers] = useHelpers()
  const [mixOpen, setMixOpen] = useState(false)
  const [draft, setDraft] = useState<Draft | null>(isNew ? draftOf(initial) : null)
  const [untouched, setUntouched] = useState(isNew)
  const backing = useMemo(() => writeBacking(jam), [jam])
  const score = useMemo(() => {
    const parsed = parseTex(backing.text)
    if ('errors' in parsed) throw new Error(parsed.errors[0]?.message)
    return parsed.score
  }, [backing.text])
  const band = useBand(score, backing.kinds)
  const { player, ready } = band

  const bars = useMemo(() => resolveBars(jam), [jam])
  // A shorter jam is drawn once before the player is back at its start.
  const at = band.at.bar < bars.length ? band.at : { bar: 0, beat: 0 }
  const chord = chordAt(bars, at.bar, at.beat)
  const next = nextChord(bars, at.bar, at.beat)
  const marks = useMemo(
    () => neckMarks({ tuning: helpers.tuning, key: jam.key, scale: jam.scale, chord, next: next && next.beats <= BEATS ? next.chord : null, layers: helpers.layers }),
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
  const apply = () => {
    if (!read || !('jam' in read)) return
    setJam(read.jam)
    setDraft(null)
    setUntouched(false)
    band.resetSpeed()
  }
  const isChanged = draft !== null && JSON.stringify(draft) !== JSON.stringify(draftOf(jam))

  const playingKeys: KeyMap = {
    Escape: () => {
      if (mixOpen) setMixOpen(false)
      else void navigate('/jam')
    },
    1: () => toggleLayer('scale'),
    2: () => toggleLayer('chord'),
    3: () => toggleLayer('next'),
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
          <small className="muted">{STYLES[(draft ?? jam).style]!.name}</small>
        </div>
        {!draft && (
          <button type="button" className="button" aria-label="Edit jam" title="Edit jam" onClick={edit}>
            <Icon name="edit" />
            <span className="wide-only">Edit jam</span>
          </button>
        )}
        <IconButton icon="settings" label="Settings" onClick={openSettings} />
      </header>
      {draft ? (
        <Builder draft={draft} problems={read && 'problems' in read ? read.problems : null} onChange={setDraft} />
      ) : (
        <main className="jam" onMouseDown={keepFocus}>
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
          <Neck
            marks={marks}
            tuning={helpers.tuning}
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
          <button type="button" className="button primary" disabled={!read || !('jam' in read)} onClick={apply}>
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
    loadSounds(setProgress, abort.signal).then(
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
