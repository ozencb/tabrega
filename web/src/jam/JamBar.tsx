import { useRef, useState, type ComponentProps, type ReactNode } from 'react'
import { Icon } from '../ui/Icon.tsx'
import { IconButton } from '../ui/IconButton.tsx'
import { Key } from '../ui/Key.tsx'
import type { Helpers } from './helpers.ts'
import type { Jam } from './chart.ts'
import { LAST_POSITION, POSITION_FRETS, TUNINGS, type Layers, type TuningId } from './neck.ts'
import type { PartKind } from './parts.ts'
import { CHARTS } from './TheoryChart.tsx'
import { keyName, SCALES, type ScaleId } from './theory.ts'

export type Mix = Record<PartKind, { mute: boolean; volume: number }>

const PARTS: [PartKind, string][] = [
  ['drums', 'Drums'],
  ['bass', 'Bass'],
  ['chords', 'Chords'],
]

interface BarProps {
  ready: boolean
  /** Shown on the play button while the sounds are on their way. */
  waiting: string | null
  playing: boolean
  tempo: number
  click: boolean
  mixOpen: boolean
  onPlay(): void
  onSpeed(direction: 1 | -1): void
  onClick(): void
  onMix(): void
}

export function JamBar({ ready, waiting, playing, tempo, click, mixOpen, onPlay, onSpeed, onClick, onMix }: BarProps) {
  // As in the player, a click must not leave focus behind for Space to press again.
  return (
    <div className="player-bar full" role="toolbar" aria-label="Playback" onMouseDown={event => event.preventDefault()}>
      <div className="controls">
        <button type="button" className="button play" aria-label={playing ? 'Pause' : 'Play'} disabled={!ready} onClick={onPlay}>
          {waiting ?? (
            <>
              <Icon name={playing ? 'pause' : 'play'} />
              <Key k="Space" />
            </>
          )}
        </button>
        <button type="button" className="button step" aria-label="Slower" title="Slower" onClick={() => onSpeed(-1)}>
          −
        </button>
        <output className="readout tempo">{tempo} bpm</output>
        <button type="button" className="button step" aria-label="Faster" title="Faster" onClick={() => onSpeed(1)}>
          +
        </button>
        <span className="grow" />
        <button type="button" className="button" aria-label="Metronome" aria-pressed={click} onClick={onClick}>
          <Icon name="click" />
          <span>Click</span>
          <Key k="M" />
        </button>
        <button type="button" className="button" aria-label="Mix" aria-expanded={mixOpen} onClick={onMix}>
          <Icon name="tracks" />
          <span>Mix</span>
          <Key k="V" />
        </button>
      </div>
    </div>
  )
}

interface MixProps {
  mix: Mix
  countIn: boolean
  onMix(mix: Mix): void
  onCountIn(on: boolean): void
}

export function MixPanel({ mix, countIn, onMix, onCountIn }: MixProps) {
  return (
    <section className="panel" aria-label="Mix">
      <h2>Mix</h2>
      <ul className="mix">
        {PARTS.map(([kind, name]) => (
          <li key={kind}>
            <span>{name}</span>
            <button type="button" className="button outline" aria-label={`Mute ${name}`} aria-pressed={mix[kind].mute} onClick={() => onMix({ ...mix, [kind]: { ...mix[kind], mute: !mix[kind].mute } })}>
              Mute
            </button>
            <input
              type="range"
              aria-label={`${name} volume`}
              min={0}
              max={100}
              value={mix[kind].volume}
              onChange={event => onMix({ ...mix, [kind]: { ...mix[kind], volume: Number(event.target.value) } })}
            />
          </li>
        ))}
      </ul>
      <label className="switch">
        <span className="grow">Count in before playing</span>
        <input type="checkbox" checked={countIn} onChange={event => onCountIn(event.target.checked)} />
      </label>
    </section>
  )
}

/** Gives the keyboard back after a choice by mouse or touch, so that Space plays. Choosing by keyboard keeps it. */
function MenuSelect({ onChange, ...props }: ComponentProps<'select'>) {
  const byPointer = useRef(false)
  return (
    <select
      {...props}
      onPointerDown={() => (byPointer.current = true)}
      onKeyDown={() => (byPointer.current = false)}
      onChange={event => {
        if (byPointer.current) event.target.blur()
        onChange?.(event)
      }}
    />
  )
}

const LAYERS: [keyof Layers, string, string][] = [
  ['scale', 'Scale', '1'],
  ['chord', 'Chord notes', '2'],
  ['next', 'Next chord', '3'],
]

const LABELS: [Helpers['label'], string][] = [
  ['note', 'Note'],
  ['role', 'Role'],
  ['none', 'Nothing'],
]

interface HelperProps {
  jam: Jam
  helpers: Helpers
  onHelpers(change: Partial<Helpers>): void
  onScale(scale: ScaleId): void
}

/** What the neck shows. */
export function HelperBar({ jam, helpers, onHelpers, onScale }: HelperProps) {
  const { layers, label, tuning, position, chart, chartOn } = helpers
  const [open, setOpen] = useState(false)
  const group = (name: string, children: ReactNode) => (
    <div className="helper-group" role="group" aria-label={name}>
      <span className="muted">{name}</span>
      {children}
    </div>
  )
  const choice = (name: string, pressed: boolean, run: () => void, key?: string) => (
    <button key={name} type="button" className="button outline" aria-label={name} aria-pressed={pressed} onClick={run}>
      {name}
      {key && <Key k={key} />}
    </button>
  )
  return (
    <div className="helper-bar">
      {group('Show', LAYERS.map(([id, name, key]) => choice(name, layers[id], () => onHelpers({ layers: { ...layers, [id]: !layers[id] } }), key)))}
      <button type="button" className="button outline" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="settings" />
        View
      </button>
      {open && (
        <>
          {group('Label by', LABELS.map(([id, name]) => choice(name, label === id, () => onHelpers({ label: id }))))}
          {group(
            'Neck',
            <>
              {choice('Whole', position === null, () => onHelpers({ position: null }))}
              {position === null ? (
                choice('One position', false, () => onHelpers({ position: 5 }))
              ) : (
                <>
                  <IconButton icon="back" label="Lower position" disabled={position <= 1} onClick={() => onHelpers({ position: position - 1 })} />
                  <span className="frets">{`Frets ${position}–${position + POSITION_FRETS - 1}`}</span>
                  <IconButton icon="next" label="Higher position" disabled={position >= LAST_POSITION} onClick={() => onHelpers({ position: position + 1 })} />
                </>
              )}
              <MenuSelect aria-label="Instrument and tuning" value={tuning} onChange={event => onHelpers({ tuning: event.target.value as TuningId })}>
                {Object.entries(TUNINGS).map(([id, { name }]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </MenuSelect>
            </>,
          )}
          {group('Theory', [
            choice('Off', !chartOn, () => onHelpers({ chartOn: false })),
            ...CHARTS.map(([id, name]) => choice(name, chartOn && chart === id, () => onHelpers({ chart: id, chartOn: true }))),
          ])}
          {group(
            'Scale',
            <MenuSelect aria-label="Scale" value={jam.scale} onChange={event => onScale(event.target.value as ScaleId)}>
              {SCALES.map(({ id, name }) => (
                <option key={id} value={id}>
                  {`${keyName(jam.key, id)} ${name}`}
                </option>
              ))}
            </MenuSelect>,
          )}
        </>
      )}
    </div>
  )
}
