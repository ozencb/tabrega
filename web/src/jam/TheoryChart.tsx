import { Dialog } from '../ui/Dialog.tsx'
import type { Jam } from './chart.ts'
import { circleSegments, intervalCells, keyChords, notesOutside } from './charts.ts'
import type { ChartId } from './helpers.ts'
import { noteName, type Chord } from './theory.ts'

export const CHARTS: [ChartId, string][] = [
  ['circle', 'Circle'],
  ['key', 'In key'],
  ['intervals', 'Intervals'],
]

interface Props {
  chart: ChartId
  jam: Jam
  bars: Chord[][]
  chord: Chord
  /** Set only when the change is close. */
  next: Chord | null
  large?: boolean
}

export function TheoryChart({ large = false, ...props }: Props) {
  return (
    <div className={large ? 'theory large' : 'theory'} data-chart={props.chart}>
      {props.chart === 'circle' ? <Circle {...props} /> : props.chart === 'key' ? <InKey {...props} large={large} /> : <Intervals {...props} />}
    </div>
  )
}

const ABOUT: Record<ChartId, string> = {
  circle: 'Neighbours on the circle share all but one note of their scale.',
  key: "Chords built only from the scale's notes.",
  intervals: 'Distance of each note from the root of the current chord.',
}

const MARKS: Record<ChartId, [string, string][]> = {
  circle: [
    ['current', 'Current chord'],
    ['next', 'Next chord'],
    ['used', 'In this jam'],
    ['home', 'Key'],
  ],
  key: [],
  intervals: [
    ['both', 'Chord and scale'],
    ['chord', 'Chord only'],
    ['scale', 'Scale only'],
  ],
}

interface DialogProps extends Omit<Props, 'large'> {
  onChart(chart: ChartId): void
  onPlay(): void
  onClose(): void
}

export function TheoryDialog({ onChart, onPlay, onClose, ...props }: DialogProps) {
  return (
    <Dialog
      title="Theory"
      className="theory-dialog"
      onClose={onClose}
      // The page's own keys rest while a dialog is open, and playing has to go on from here.
      onKeyDown={event => {
        if (event.code !== 'Space') return
        event.preventDefault()
        if (!event.repeat) onPlay()
      }}
    >
      <div className="theory-tabs">
        {CHARTS.map(([id, name]) => (
          <button key={id} type="button" className="button outline" aria-pressed={props.chart === id} onClick={() => onChart(id)}>
            {name}
          </button>
        ))}
      </div>
      <TheoryChart {...props} large />
      {MARKS[props.chart].length > 0 && (
        <ul className="theory-legend">
          {MARKS[props.chart].map(([mark, text]) => (
            <li key={mark}>
              <i data-mark={mark} /> {text}
            </li>
          ))}
        </ul>
      )}
      <p>{ABOUT[props.chart]}</p>
      <div className="actions">
        <button type="button" className="button outline" onClick={onClose}>
          Close
        </button>
      </div>
    </Dialog>
  )
}

/** Where a segment sits, on a clock face that starts at the top. */
function around(index: number, radius: number) {
  const angle = (index * Math.PI) / 6
  return { x: radius * Math.sin(angle), y: -radius * Math.cos(angle) }
}

function Circle({ jam, bars, chord, next }: Props) {
  const segments = circleSegments({ key: jam.key, scale: jam.scale, chords: bars.flat(), current: chord, next })
  return (
    <svg viewBox="-100 -100 200 200" role="img" aria-label={`Circle of fifths, on ${chord.name}`}>
      {segments.map(({ ring, index, label, home, used, current, next }) => {
        const { x, y } = around(index, ring === 'major' ? 82 : 49)
        return (
          <g key={label} data-ring={ring} data-index={index} data-home={home} data-used={used} data-current={current} data-next={next}>
            <circle cx={x} cy={y} r={ring === 'major' ? 17 : 12.5} />
            <text x={x} y={y} className={label.includes('/') ? 'long' : undefined}>
              {label}
            </text>
          </g>
        )
      })}
    </svg>
  )
}

function InKey({ jam, bars, chord, large }: Props) {
  const isOutside = (chord: Chord) => notesOutside(chord, jam.key, jam.scale).length > 0
  const played = large ? [...new Map(bars.flat().map(chord => [chord.name, chord])).values()] : [chord]
  return (
    <>
      <ol className="theory-key">
        {keyChords(jam.key, jam.scale).map(({ root, name, numeral }) => (
          <li key={name} data-current={root === chord.root && !isOutside(chord)}>
            {large && <small>{numeral}</small>}
            {name}
          </li>
        ))}
      </ol>
      {played.filter(isOutside).map(played => (
        <p key={played.name} data-current={played.name === chord.name}>
          {played.name} outside: {notesOutside(played, jam.key, jam.scale).map(note => noteName(note, jam.key, jam.scale, played)).join(' ')}
        </p>
      ))}
    </>
  )
}

function Intervals({ jam, chord }: Props) {
  const cells = intervalCells(chord, jam.key, jam.scale)
  const clashes = cells.filter(cell => cell.chord && !cell.scale)
  return (
    <>
      <ol className="theory-intervals">
        {cells.map(cell => (
          <li key={cell.note} data-mark={cell.chord ? (cell.scale ? 'both' : 'chord') : cell.scale ? 'scale' : undefined}>
            <b>{cell.role}</b>
            <small>{cell.name}</small>
          </li>
        ))}
      </ol>
      {clashes.length > 0 && <p>In the chord, not the scale: {clashes.map(cell => cell.name).join(' ')}</p>}
    </>
  )
}
