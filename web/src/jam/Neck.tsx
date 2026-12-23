import './jam.css'
import { FRETS, TUNINGS, type Mark, type TuningId } from './neck.ts'

/** How many frets one position shows. */
export const POSITION_FRETS = 5
export const LAST_POSITION = FRETS - POSITION_FRETS + 1

const GAP = 38
const TOP = 24
const EDGE = 14
const OPEN = 46
const RADIUS = 15
const INLAYS = [3, 5, 7, 9, 12, 15]

export interface NeckProps {
  marks: Mark[]
  tuning: TuningId
  /** The first fret shown, or null for the whole neck. */
  position: number | null
  label: 'note' | 'role' | 'none'
  nameOf(note: number): string
  roleOf(note: number): string
}

export function Neck({ marks, tuning, position, label, nameOf, roleOf }: NeckProps) {
  const strings = TUNINGS[tuning].strings.length
  const first = position ?? 1
  const last = position === null ? FRETS : position + POSITION_FRETS - 1
  // Open strings belong to the first position.
  const left = first === 1 ? OPEN : EDGE
  const width = position === null ? 1200 : 480
  const board = width - left - EDGE
  const height = TOP + GAP * (strings - 1) + 52
  const bottom = TOP + GAP * (strings - 1) + EDGE

  /** Where the wire of a fret is. On the whole neck, frets get narrower as on a guitar. */
  const wire = (fret: number) =>
    left + board * (position === null ? (1 - 2 ** (-fret / 12)) / (1 - 2 ** (-FRETS / 12)) : (fret - first + 1) / POSITION_FRETS)
  const middle = (fret: number) => (fret === 0 ? left / 2 : (wire(fret - 1) + wire(fret)) / 2)
  const stringY = (string: number) => TOP + GAP * (string - 1)
  const frets = Array.from({ length: last - first + 1 }, (_, index) => first + index)
  const shown = marks.filter(({ fret }) => (fret === 0 ? first === 1 : fret >= first && fret <= last))
  const centre = (TOP - EDGE + bottom) / 2

  return (
    <div className={position === null ? 'neck whole' : 'neck'}>
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Neck">
        <rect className="board" x={left} y={TOP - EDGE} width={board} height={bottom - TOP + EDGE} />
        {frets
          .filter(fret => INLAYS.includes(fret))
          .map(fret =>
            (fret === 12 ? [-GAP, GAP] : [0]).map(offset => <circle key={`${fret}${offset}`} className="inlay" cx={middle(fret)} cy={centre + offset} r={7} />),
          )}
        {[first - 1, ...frets].map(fret => (
          <line key={fret} className={fret === 0 ? 'wire nut' : 'wire'} x1={wire(fret)} x2={wire(fret)} y1={TOP - EDGE} y2={bottom} />
        ))}
        {TUNINGS[tuning].strings.map((open, index) => (
          <line key={open} className="string" x1={left} x2={left + board} y1={stringY(index + 1)} y2={stringY(index + 1)} strokeWidth={1 + index * 0.45} />
        ))}
        {frets
          .filter(fret => position !== null || fret === 1 || INLAYS.includes(fret))
          .map(fret => (
            <text key={fret} className="fret" x={middle(fret)} y={height - 14}>
              {fret}
            </text>
          ))}
        {shown.map(({ string, fret, note, kind, coming }) => {
          const x = middle(fret)
          const y = stringY(string)
          return (
            <g key={`${string}-${fret}`} data-kind={kind} data-string={string} data-fret={fret} data-coming={coming}>
              {coming && <circle className="ring" cx={x} cy={y} r={RADIUS + 3.5} />}
              {kind === 'root' ? <rect x={x - RADIUS} y={y - RADIUS} width={RADIUS * 2} height={RADIUS * 2} rx={3} /> : <circle className="dot" cx={x} cy={y} r={RADIUS} />}
              {label !== 'none' && (
                <text x={x} y={y}>
                  {label === 'note' ? nameOf(note) : roleOf(note)}
                </text>
              )}
            </g>
          )
        })}
      </svg>
    </div>
  )
}
