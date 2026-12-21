import type { PlayerState } from '@tabrega/shared/api'

const STAFFS: [PlayerState['staff'], string][] = [
  ['tab', 'Tab'],
  ['notes', 'Notes'],
  ['both', 'Both'],
]

interface Props {
  names: string[]
  state: PlayerState
  onChange(part: Partial<PlayerState>): void
}

export function TracksPanel({ names, state, onChange }: Props) {
  const update = (index: number, part: Partial<PlayerState['tracks'][number]>) =>
    onChange({ tracks: state.tracks.map((track, i) => (i === index ? { ...track, ...part } : track)) })

  // In score order, and never empty.
  const toggle = (index: number) => {
    const shown = state.shownTracks.includes(index) ? state.shownTracks.filter(i => i !== index) : [...state.shownTracks, index].sort((a, b) => a - b)
    if (shown.length) onChange({ shownTracks: shown })
  }

  return (
    <>
      <h2>Tracks</h2>
      <ul className="tracks">
        {state.tracks.map((track, index) => {
          const name = names[index] || `Track ${index + 1}`
          return (
            <li key={index}>
              <button type="button" className="track-name" aria-pressed={state.shownTracks.includes(index)} onClick={() => toggle(index)}>
                {name}
              </button>
              <button type="button" aria-label={`Mute ${name}`} title="Mute" aria-pressed={track.mute} onClick={() => update(index, { mute: !track.mute })}>
                M
              </button>
              <button type="button" aria-label={`Solo ${name}`} title="Solo" aria-pressed={track.solo} onClick={() => update(index, { solo: !track.solo })}>
                S
              </button>
              <input type="range" aria-label={`${name} volume`} min={0} max={100} value={track.volume} onChange={event => update(index, { volume: Number(event.target.value) })} />
            </li>
          )
        })}
      </ul>
      <div className="segments" role="group" aria-label="Show as">
        {STAFFS.map(([value, label]) => (
          <button key={value} type="button" aria-pressed={state.staff === value} onClick={() => onChange({ staff: value })}>
            {label}
          </button>
        ))}
      </div>
      <label className="switch">
        <span className="grow">Count in before playing</span>
        <input type="checkbox" checked={state.countIn} onChange={event => onChange({ countIn: event.target.checked })} />
      </label>
    </>
  )
}
