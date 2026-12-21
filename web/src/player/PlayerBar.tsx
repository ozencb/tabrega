import type { PlayerState } from '@tabrega/shared/api'
import type { ReactNode } from 'react'
import { Icon, type IconName } from '../ui/Icon.tsx'

export type Panel = 'speed' | 'trainer' | 'tracks'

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
  /** The editor has its own controls for tracks, and no trainer. */
  compact?: boolean
}

export function describeLoop(loop: PlayerState['loop']): string {
  if (!loop) return 'Loop'
  return loop.startBar === loop.endBar ? `Bar ${loop.startBar + 1}` : `${loop.startBar + 1} to ${loop.endBar + 1}`
}

export function PlayerBar({ state, speed, training, ready, playing, panel, onPlay, onPanel, onLoop, onClick, compact }: Props) {
  const button = (icon: IconName, label: string, text: ReactNode, props: object, run: () => void) => (
    <button type="button" className="button" aria-label={label} disabled={!ready} onClick={run} {...props}>
      <Icon name={icon} />
      <span>{text}</span>
    </button>
  )
  return (
    <div className="player-bar" role="toolbar" aria-label="Playback">
      <button type="button" className="button play" aria-label={playing ? 'Pause' : 'Play'} disabled={!ready} onClick={onPlay}>
        <Icon name={playing ? 'pause' : 'play'} />
      </button>
      {button('speed', `Speed ${speed}%`, `${speed}%`, { 'aria-expanded': panel === 'speed' }, () => onPanel('speed'))}
      {button('loop', state.loop ? `Stop looping ${describeLoop(state.loop)}` : 'Loop', describeLoop(state.loop), { 'aria-pressed': state.loop !== null }, onLoop)}
      {!compact && button('trainer', 'Trainer', 'Trainer', { 'aria-expanded': panel === 'trainer', className: training ? 'button training' : 'button' }, () => onPanel('trainer'))}
      {button('click', 'Metronome', 'Click', { 'aria-pressed': state.click }, onClick)}
      {!compact && button('tracks', 'Tracks', 'Tracks', { 'aria-expanded': panel === 'tracks' }, () => onPanel('tracks'))}
    </div>
  )
}
