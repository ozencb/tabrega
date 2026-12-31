import { useSyncExternalStore } from 'react'
import { isLeftHanded, onThemeChange } from '../theme.ts'
import { shapeText, type Shape } from './shapes.ts'

const GAP = 14
const FRET = 17
const TOP = 20
const FRETS = 4
/** Room for the number of the first fret. */
const SIDE = 24

interface Props {
  shape: Shape
  /** Set if it is not simply the chord, such as C/E. */
  name: string | null
  selected: boolean
  onPick(): void
}

/** A small chord diagram, with the lowest string on the left. */
export function ChordBox({ shape, name, selected, onPick }: Props) {
  const leftHanded = useSyncExternalStore(onThemeChange, isLeftHanded)
  const pressed = shape.flatMap(fret => fret || [])
  const first = Math.max(0, ...pressed) <= FRETS ? 1 : Math.min(...pressed)
  const last = shape.length - 1
  const board = last * GAP
  const x = (string: number) => SIDE + (leftHanded ? string : last - string) * GAP
  return (
    <button type="button" className="button outline chord-box" aria-label={name ? `${shapeText(shape)}, ${name}` : shapeText(shape)} aria-pressed={selected} onClick={onPick}>
      <svg viewBox={`0 0 ${board + SIDE * 2} ${TOP + FRETS * FRET + 6}`} aria-hidden="true">
        {shape.map((_, string) => (
          <line key={string} x1={x(string)} x2={x(string)} y1={TOP} y2={TOP + FRETS * FRET} />
        ))}
        {Array.from({ length: FRETS + 1 }, (_, fret) => (
          <line key={fret} className={first === 1 && fret === 0 ? 'nut' : undefined} x1={SIDE} x2={SIDE + board} y1={TOP + fret * FRET} y2={TOP + fret * FRET} />
        ))}
        {first > 1 && (
          <text x={leftHanded ? SIDE + board + 15 : SIDE - 15} y={TOP + FRET / 2}>
            {first}
          </text>
        )}
        {shape.map((fret, string) =>
          fret ? (
            <circle key={string} cx={x(string)} cy={TOP + (fret - first + 0.5) * FRET} r={5.5} />
          ) : (
            <text key={string} x={x(string)} y={TOP - 10}>
              {fret === 0 ? '○' : '×'}
            </text>
          ),
        )}
      </svg>
      {shapeText(shape)}
      {name && <strong>{name}</strong>}
    </button>
  )
}
