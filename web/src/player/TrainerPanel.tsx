import { validateTrainer, type TrainerRun, type TrainerSettings } from './trainer.ts'

const FIELDS: [keyof TrainerSettings, string][] = [
  ['from', 'Start at (%)'],
  ['to', 'Finish at (%)'],
  ['step', 'Speed up by (%)'],
  ['passes', 'Passes at each speed'],
]

export interface TrainerOptions {
  settings: TrainerSettings
  metronome: boolean
  clickOnly: boolean
}

interface Props {
  options: TrainerOptions
  run: TrainerRun | null
  hasLoop: boolean
  onChange(options: TrainerOptions): void
  onStart(): void
  onStop(): void
}

function describeRun({ speed, passesLeft, settings }: TrainerRun): string {
  if (speed >= settings.to) return `Holding at ${speed}%.`
  const next = Math.min(speed + settings.step, settings.to)
  return `Now ${speed}%. ${passesLeft} ${passesLeft === 1 ? 'pass' : 'passes'} until ${next}%.`
}

export function TrainerPanel({ options, run, hasLoop, onChange, onStart, onStop }: Props) {
  const problem = validateTrainer(options.settings)
  return (
    <>
      <h2>Speed trainer</h2>
      <p aria-live="polite">
        {run ? describeRun(run) : `Repeats ${hasLoop ? 'your loop' : 'the whole song'} and speeds up as you go.`}
      </p>
      {FIELDS.map(([key, label]) => (
        <label className="switch" key={key}>
          <span className="grow">{label}</span>
          <input
            type="number"
            inputMode="numeric"
            disabled={run !== null}
            value={Number.isNaN(options.settings[key]) ? '' : options.settings[key]}
            onChange={event => onChange({ ...options, settings: { ...options.settings, [key]: event.target.valueAsNumber } })}
          />
        </label>
      ))}
      <label className="switch">
        <span className="grow">Metronome follows the speed</span>
        <input type="checkbox" checked={options.metronome || options.clickOnly} disabled={options.clickOnly} onChange={event => onChange({ ...options, metronome: event.target.checked })} />
      </label>
      <label className="switch">
        <span className="grow">Click only, mute the tracks</span>
        <input type="checkbox" checked={options.clickOnly} onChange={event => onChange({ ...options, clickOnly: event.target.checked })} />
      </label>
      {problem && <div className="problem">{problem}</div>}
      <button type="button" className={`button wide ${run ? 'outline' : 'primary'}`} disabled={!run && problem !== null} onClick={run ? onStop : onStart}>
        {run ? 'Stop trainer' : 'Start trainer'}
      </button>
    </>
  )
}
