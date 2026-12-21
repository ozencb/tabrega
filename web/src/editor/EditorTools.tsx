import type { ReactNode } from 'react'
import { DRUM_SOUNDS, type Effect } from './song-edit.ts'

const LENGTHS: [number, string, string][] = [
  [1, '1', 'Whole note'],
  [2, '1/2', 'Half note'],
  [4, '1/4', 'Quarter note'],
  [8, '1/8', 'Eighth note'],
  [16, '1/16', 'Sixteenth note'],
  [32, '1/32', 'Thirty-second note'],
]

const EFFECTS: [Effect, string, string][] = [
  ['tie', 'Tie', 'T'],
  ['hammer', 'Hammer-on', 'H'],
  ['slide', 'Slide', 'S'],
  ['vibrato', 'Vibrato', 'V'],
  ['palmMute', 'Palm mute', 'P'],
]

export interface EditorActions {
  length(duration: number): void
  dot(): void
  triplet(): void
  rest(): void
  effect(effect: Effect): void
  drum(sound: string): void
  fret(digit: number): void
  clear(): void
  addBeat(): void
  deleteBeat(): void
  addBar(): void
  deleteBar(): void
  copyBar(): void
  pasteBar(): void
}

interface Props {
  enabled: boolean
  isDrums: boolean
  duration: number | null
  dotted: boolean
  triplet: boolean
  isRest: boolean
  effects: Effect[]
  drums: string[]
  canPaste: boolean
  actions: EditorActions
}

export function EditorTools({ enabled, isDrums, duration, dotted, triplet, isRest, effects, drums, canPaste, actions }: Props) {
  const button = (label: string, text: ReactNode, run: () => void, pressed?: boolean, title = label, disabled = !enabled) => (
    <button key={label} type="button" className="button" aria-label={label} title={title} aria-pressed={pressed} disabled={disabled} onClick={run}>
      {text}
    </button>
  )
  return (
    <div className="editor-tools">
      <div role="toolbar" aria-label="Editing">
        <div role="group" aria-label="Length">
          {LENGTHS.map(([value, text, label]) => button(label, text, () => actions.length(value), duration === value))}
          {button('Dot', 'Dot', actions.dot, dotted, 'Dot (.)')}
          {button('Triplet', 'Triplet', actions.triplet, triplet, 'Triplet (3 in the time of 2)')}
          {button('Rest', 'Rest', actions.rest, isRest, 'Rest (R)')}
        </div>
        {isDrums ? (
          <div role="group" aria-label="Drums">
            {DRUM_SOUNDS.map(([sound, label]) => button(label, label, () => actions.drum(sound), drums.includes(sound)))}
          </div>
        ) : (
          <div role="group" aria-label="Technique">
            {EFFECTS.map(([effect, label, key]) => button(label, label, () => actions.effect(effect), effects.includes(effect), `${label} (${key})`))}
          </div>
        )}
        <div role="group" aria-label="Beats and bars">
          {button('Add beat', '+ Beat', actions.addBeat, undefined, 'Add beat after this one (Enter)')}
          {button('Delete beat', 'Delete beat', actions.deleteBeat, undefined, 'Delete beat (Shift+Delete)')}
          {button('Add bar', '+ Bar', actions.addBar)}
          {button('Delete bar', 'Delete bar', actions.deleteBar)}
          {button('Copy bar', 'Copy', actions.copyBar, undefined, 'Copy this bar in every track')}
          {button('Paste bar', 'Paste', actions.pasteBar, undefined, 'Paste the copied bar after this one', !enabled || !canPaste)}
        </div>
      </div>
      {!isDrums && (
        <div className="fret-pad" role="group" aria-label="Frets">
          {[1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map(digit => button(`Fret ${digit}`, digit, () => actions.fret(digit)))}
          {button('Clear note', 'Clear', actions.clear)}
        </div>
      )}
    </div>
  )
}
