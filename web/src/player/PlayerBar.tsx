import type { PlayerState } from '@tabrega/shared/api'
import type { ReactNode } from 'react'
import { Icon, type IconName } from '../ui/Icon.tsx'
import { Key } from '../ui/Key.tsx'

export type Panel = 'speed' | 'trainer' | 'tuner' | 'tracks'

interface Props {
  state: PlayerState
  /** What is heard now, which the trainer can change. */
  speed: number
  training: boolean
  ready: boolean
  playing: boolean
  panel: Panel | null
  onPlay(): void
  onPanel(panel: Panel): void
  onLoop(): void
  onClick(): void
  /** Whether the neck is open. */
  neck?: boolean
  onNeck?(): void
  onSpeed?(direction: 1 | -1): void
  /** Shown above the controls of the player. */
  strip?: ReactNode
  /** The editor has its own controls for tracks, and no trainer. */
  compact?: boolean
}

export function describeLoop(loop: PlayerState['loop']): string {
  if (!loop) return 'Loop'
  return loop.startBar === loop.endBar ? `Bar ${loop.startBar + 1}` : `${loop.startBar + 1} to ${loop.endBar + 1}`
}

export function PlayerBar({ state, speed, training, ready, playing, panel, onPlay, onPanel, onLoop, onClick, neck, onNeck, onSpeed, strip, compact }: Props) {
  // The editor gives most letters to notes, so only the keys it shares are shown there.
  const hint = (k: string) => (k && (!compact || k === 'L') ? <Key k={k} /> : null)
  const button = (icon: IconName, label: string, text: ReactNode, key: string, props: object, run: () => void) => (
    <button type="button" className="button" aria-label={label} disabled={!ready} onClick={run} {...props}>
      <Icon name={icon} />
      <span>{text}</span>
      {hint(key)}
    </button>
  )
  const play = (
    <button type="button" className="button play" aria-label={playing ? 'Pause' : 'Play'} disabled={!ready} onClick={onPlay}>
      <Icon name={playing ? 'pause' : 'play'} />
      <Key k="Space" />
    </button>
  )
  const metronome = button('click', 'Metronome', 'Click', 'M', { 'aria-pressed': state.click }, onClick)
  const step = (direction: 1 | -1, label: string, sign: string) => (
    <button type="button" className="button step" aria-label={label} title={label} disabled={!ready} onClick={() => onSpeed?.(direction)}>
      {sign}
    </button>
  )

  if (compact) {
    return (
      <div className="player-bar compact" role="toolbar" aria-label="Playback">
        {play}
        {button('speed', `Speed ${speed}%`, `${speed}%`, '', { 'aria-expanded': panel === 'speed' }, () => onPanel('speed'))}
        {button('loop', state.loop ? `Stop looping ${describeLoop(state.loop)}` : 'Loop', describeLoop(state.loop), 'L', { 'aria-pressed': state.loop !== null }, onLoop)}
        {metronome}
      </div>
    )
  }
  // A click must not leave focus behind, or Space would press that control again instead of playing.
  return (
    <div className="player-bar full" role="toolbar" aria-label="Playback" onMouseDown={event => event.preventDefault()}>
      {strip}
      <div className="controls">
        {play}
        {step(-1, 'Slower', '−')}
        <button
          type="button"
          className={training ? 'button readout training' : 'button readout'}
          aria-label={`Speed ${speed}%`}
          aria-expanded={panel === 'speed'}
          disabled={!ready}
          onClick={() => onPanel('speed')}
        >
          {speed}%
        </button>
        {step(1, 'Faster', '+')}
        <span className="grow" />
        {button('trainer', 'Trainer', 'Trainer', 'T', { 'aria-expanded': panel === 'trainer', className: training ? 'button training' : 'button' }, () => onPanel('trainer'))}
        {metronome}
        {button('neck', 'Neck', 'Neck', 'N', { 'aria-pressed': neck }, () => onNeck?.())}
        {button('tuner', 'Tuner', 'Tuner', 'U', { 'aria-expanded': panel === 'tuner', className: 'button tuner-toggle' }, () => onPanel('tuner'))}
        {button('tracks', 'Tracks', 'Tracks', 'V', { 'aria-expanded': panel === 'tracks' }, () => onPanel('tracks'))}
      </div>
    </div>
  )
}
