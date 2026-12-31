import './tools.css'
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { Link, useNavigate } from 'react-router'
import { pitch, TUNINGS } from '../editor/tunings.ts'
import { Neck, type NeckTap } from '../jam/Neck.tsx'
import type { Mark } from '../jam/neck.ts'
import { useKeys } from '../keys.ts'
import { Icon } from '../ui/Icon.tsx'
import { IconButton } from '../ui/IconButton.tsx'
import { Key } from '../ui/Key.tsx'
import { usePopups } from '../ui/popups.tsx'
import { ChordBox } from './ChordBox.tsx'
import { readChords, type ChordSettings } from './chord-settings.ts'
import { CHORD_TYPES, chordOf, nameChord, noteIn, overBass, plainNote, rootOf, spelled, type ChordType, type NamedChord } from './chords.ts'
import { keepFocus, letGo } from './focus.ts'
import { useMidi, type MidiProblem } from './midi.ts'
import { findShapes, hasBass, shapeNotes, shapeText, type Shape } from './shapes.ts'
import { strumTex } from './strum.ts'
import { stringNames } from './tuning.ts'
import { useStrum } from './useStrum.ts'

const KEY = 'tabrega-chords'
/** Below this width the whole neck does not fit. */
const NARROW = '(max-width: 931px)'
const SPAN = 5
const LAST_FIRST = 11
const MOVE = 3
const MOST_OTHER_NAMES = 3

const PROBLEMS: Record<MidiProblem, string> = {
  insecure: 'Browsers allow MIDI only over HTTPS. You can still tap the neck.',
  unsupported: 'This browser has no MIDI. Safari does not offer it. You can still tap the neck.',
  denied: "MIDI is blocked. Allow it for this site in your browser's settings, then try again.",
}

function savedSettings(): ChordSettings {
  try {
    return readChords(localStorage.getItem(KEY))
  } catch {
    return readChords(null)
  }
}

function watchWidth(changed: () => void): () => void {
  const narrow = matchMedia(NARROW)
  narrow.addEventListener('change', changed)
  return () => narrow.removeEventListener('change', changed)
}

/** The first fret to show, so that all of a shape is seen. */
function firstFret(shape: Shape): number {
  const pressed = shape.flatMap(fret => fret || [])
  return Math.max(0, ...pressed) <= SPAN ? 1 : Math.min(LAST_FIRST, ...pressed)
}

function marksOf(strings: number[], shape: Shape, root: number | undefined): Mark[] {
  return shape.map((fret, index) => {
    const note = fret === null ? -1 : (strings[index]! + fret) % 12
    return { string: index + 1, fret: fret ?? 0, note, kind: fret === null ? 'scale' : note === root ? 'root' : 'chord', coming: false }
  })
}

const muted = (strings: number[]): Shape => strings.map(() => null)

export function ChordPage() {
  const navigate = useNavigate()
  const { openSettings } = usePopups()
  const [settings, setSettings] = useState(savedSettings)
  const { mode, root, type } = settings
  const [tuning, names] = TUNINGS.find(([name]) => name === settings.tuning)!
  const strings = useMemo(() => names.map(pitch), [names])
  const shapes = useMemo(() => findShapes(strings, root, type), [strings, root, type])
  const [picked, setPicked] = useState(0)
  const [frets, setFrets] = useState(() => muted(strings))
  /** The last chord held on a MIDI keyboard, until the neck is tapped. */
  const [keys, setKeys] = useState<number[]>([])
  const [first, setFirst] = useState(1)
  const narrow = useSyncExternalStore(watchWidth, () => matchMedia(NARROW).matches)
  const { host, loading, strum } = useStrum()

  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(settings))
    } catch {
      // They still apply until the page is closed.
    }
  }, [settings])

  const change = (part: Partial<ChordSettings>) => {
    setSettings({ ...settings, ...part })
    setPicked(0)
  }
  const naming = mode === 'name'
  /** Only the neck or the keyboard says what is played, never both. */
  const showFrets = (next: Shape) => {
    setFrets(next)
    setKeys([])
  }
  const midi = useMidi(notes => {
    if (!naming) return
    setFrets(muted(strings))
    setKeys(notes)
  })
  const found = keys.length ? nameChord(keys) : nameChord(shapeNotes(strings, frets), hasBass(strings))
  const chord: NamedChord | undefined = naming ? found.names[0] : chordOf(root, type)
  const shape = naming ? frets : shapes[picked]
  const canPlay = shape?.some(fret => fret !== null) ?? false
  const play = () => {
    if (shape && canPlay) void strum(strumTex(strings, shape))
  }
  useKeys({ Escape: () => void navigate('/tools'), Space: play })

  const tapped = (string: number, fret: number) => showFrets(frets.map((other, index) => (index !== string - 1 ? other : other === fret ? null : fret)))
  const labels = stringNames(strings)
  const tap: NeckTap = {
    onTap: tapped,
    nameOf: (string, fret) => `${labels[string - 1]} string, ${fret ? `fret ${fret}` : 'open'}`,
    isOn: (string, fret) => frets[string - 1] === fret,
  }
  const nameShape = () => {
    if (!shape) return
    showFrets(shape)
    setFirst(firstFret(shape))
    setSettings({ ...settings, mode: 'name' })
  }
  const moreShapes = ({ root, type }: NamedChord) => {
    const same = findShapes(strings, root, type).findIndex(other => other.join() === frets.join())
    setSettings({ ...settings, mode: 'shapes', root, type })
    setPicked(Math.max(0, same))
  }

  const nameOver = (shape: Shape) => (chord && hasBass(strings) ? overBass(chord, Math.min(...shapeNotes(strings, shape)) % 12) : chord?.name)
  const slashName = (shape: Shape) => {
    const name = nameOver(shape)
    return name && name !== chord?.name ? name : null
  }
  const others = found.names.slice(1, 1 + MOST_OTHER_NAMES)
  return (
    <div className="page">
      <header className="topbar">
        <Link className="button" to="/tools" aria-label="Back to tools" title="Back to tools">
          <Icon name="back" />
        </Link>
        <h1 className="grow">Chord finder</h1>
        <IconButton icon="settings" label="Settings" onClick={openSettings} />
      </header>
      <main className="tools chords" onMouseDown={keepFocus}>
        <div className="chord-choices">
          <label className="field">
            <span>Tuning</span>
            <select
              value={tuning}
              onChange={event => {
                const next = event.target.value
                change({ tuning: next })
                showFrets(muted(TUNINGS.find(([name]) => name === next)![1].map(pitch)))
                letGo(event.target)
              }}
            >
              {TUNINGS.map(([name]) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          </label>
          <div className="chord-modes" role="group" aria-label="Find">
            <button type="button" className="button outline" aria-pressed={!naming} onClick={() => setSettings({ ...settings, mode: 'shapes' })}>
              Chord → shapes
            </button>
            <button type="button" className="button outline" aria-pressed={naming} onClick={() => setSettings({ ...settings, mode: 'name' })}>
              Frets → name
            </button>
          </div>
        </div>
        {!naming && (
          <div className="chord-choices">
            <div className="chord-roots" role="group" aria-label="Root">
              {Array.from({ length: 12 }, (_, note) => (
                <button key={note} type="button" className="button outline" aria-pressed={note === root} onClick={() => change({ root: note })}>
                  {rootOf(note, type)}
                </button>
              ))}
            </div>
            <label className="field">
              <span>Type</span>
              <select
                value={type}
                onChange={event => {
                  change({ type: event.target.value as ChordType })
                  letGo(event.target)
                }}
              >
                {CHORD_TYPES.map(({ id, name }) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
        <div className="chord-result">
          {naming ? (
            <div role="status">
              {found.notes.length === 0 ? (
                <p className="muted">Tap the frets you press.</p>
              ) : (
                <>
                  <h2>{chord?.name ?? (found.notes.length > 1 ? 'No common name' : found.notes[0])}</h2>
                  <p className="chord-notes">{found.notes.join(' ')}</p>
                  {others.length > 0 && <p className="muted">also {others.map(({ name }) => name).join(', ')}</p>}
                </>
              )}
            </div>
          ) : (
            <div>
              <h2>{shape ? nameOver(shape) : chord!.name}</h2>
              <p className="chord-notes">{spelled(chord!).join(' ')}</p>
            </div>
          )}
          <button type="button" className="button primary" aria-label="Play" disabled={!canPlay} onClick={play}>
            <Icon name="play" />
            {loading ? 'Loading…' : 'Play'} <Key k="Space" />
          </button>
        </div>
        {shape && (
          <Neck
            marks={marksOf(strings, shape, chord?.root)}
            strings={strings}
            position={naming ? (narrow ? first : null) : firstFret(shape)}
            span={SPAN}
            open
            label="note"
            nameOf={note => (note < 0 ? '×' : chord ? noteIn(chord, note) : plainNote(note))}
            roleOf={() => ''}
            {...(naming ? { tap } : {})}
          />
        )}
        {naming ? (
          <div className="chord-actions">
            {narrow && (
              <>
                <button type="button" className="button outline" disabled={first === 1} onClick={() => setFirst(Math.max(1, first - MOVE))}>
                  Lower frets
                </button>
                <button type="button" className="button outline" disabled={first === LAST_FIRST} onClick={() => setFirst(Math.min(LAST_FIRST, first + MOVE))}>
                  Higher frets
                </button>
              </>
            )}
            <button type="button" className="button outline" disabled={!found.notes.length} onClick={() => showFrets(muted(strings))}>
              Clear
            </button>
            <button type="button" className="button outline" disabled={!chord} onClick={() => chord && moreShapes(chord)}>
              More shapes
            </button>
            <button type="button" className="button outline" disabled={midi.starting} onClick={midi.on ? midi.stop : () => void midi.start()}>
              {midi.on ? 'Stop MIDI' : 'Use MIDI keyboard'}
            </button>
            {midi.on && <p className="muted">{midi.keyboards.length ? `Listening to ${midi.keyboards.join(', ')}` : 'No keyboard connected. Plug one in.'}</p>}
            {midi.problem && (
              <div className="problem" role="alert">
                {PROBLEMS[midi.problem]}
              </div>
            )}
          </div>
        ) : shapes.length ? (
          <>
            <div className="chord-shapes" role="group" aria-label="Shapes">
              {shapes.map((other, index) => (
                <ChordBox key={shapeText(other)} shape={other} name={slashName(other)} selected={index === picked} onPick={() => setPicked(index)} />
              ))}
            </div>
            <div className="chord-actions">
              <button type="button" className="button outline" onClick={nameShape}>
                Name this shape
              </button>
            </div>
          </>
        ) : (
          <p>No playable shape in this tuning.</p>
        )}
      </main>
      {/* alphaTab draws the bar it plays. It is of no use here, and has to have a size. */}
      <div className="offscreen-score" aria-hidden="true">
        <div ref={host} />
      </div>
    </div>
  )
}
