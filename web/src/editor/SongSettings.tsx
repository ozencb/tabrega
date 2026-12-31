import { useEffect, useState } from 'react'
import { Dialog } from '../ui/Dialog.tsx'
import {
  addTrack, removeTrack, renameTrack, setInfo, setInstrument, setTempo, setTimeSignature, setTuning,
  type EditResult, type SongDoc, type TrackKind,
} from './song-edit.ts'
import { pitch, TUNINGS } from './tunings.ts'

const INSTRUMENTS: [number, string][] = [
  [24, 'Nylon guitar'], [25, 'Steel guitar'], [26, 'Jazz guitar'], [27, 'Clean electric guitar'], [28, 'Muted electric guitar'],
  [29, 'Overdriven guitar'], [30, 'Distorted guitar'], [105, 'Banjo'], [32, 'Acoustic bass'], [33, 'Electric bass (fingers)'],
  [34, 'Electric bass (pick)'], [35, 'Fretless bass'], [36, 'Slap bass'], [0, 'Piano'], [4, 'Electric piano'], [16, 'Organ'],
  [40, 'Violin'], [42, 'Cello'], [48, 'Strings'], [52, 'Choir'], [56, 'Trumpet'], [65, 'Saxophone'], [73, 'Flute'],
]

export const SIGNATURES = ['2/4', '3/4', '4/4', '5/4', '3/8', '6/8', '7/8', '9/8', '12/8']

interface FieldProps {
  label: string
  value: string
  type?: 'text' | 'number'
  min?: number
  max?: number
  onCommit(value: string): void
}

/** Applies its value when it is left, so one change is one step to undo. */
function Field({ label, value, onCommit, ...input }: FieldProps) {
  const [draft, setDraft] = useState(value)
  useEffect(() => setDraft(value), [value])
  const commit = () => draft !== value && onCommit(draft)
  return (
    <label className="field">
      <span>{label}</span>
      <input {...input} value={draft} maxLength={200} onChange={event => setDraft(event.target.value)} onBlur={commit} onKeyDown={event => event.key === 'Enter' && commit()} />
    </label>
  )
}

interface Props {
  doc: SongDoc
  apply(action: (doc: SongDoc) => EditResult): void
  onClose(): void
}

export function SongSettings({ doc, apply, onClose }: Props) {
  const { score } = doc
  const [first] = score.masterBars
  const signature = `${first!.timeSignatureNumerator}/${first!.timeSignatureDenominator}`

  function changeTempo(value: string) {
    const tempo = Math.round(Number(value))
    if (tempo >= 20 && tempo <= 400) apply(song => setTempo(song, tempo))
  }

  return (
    <Dialog title="Song settings" onClose={onClose}>
      <div className="song-settings">
        <Field label="Title" value={score.title} onCommit={value => apply(song => setInfo(song, 'title', value))} />
        <Field label="Artist" value={score.artist} onCommit={value => apply(song => setInfo(song, 'artist', value))} />
        <div className="field-row">
          <Field label="Tempo" type="number" min={20} max={400} value={String(score.tempo)} onCommit={changeTempo} />
          <label className="field">
            <span>Time signature</span>
            <select
              value={signature}
              onChange={event => {
                const [beats, unit] = event.target.value.split('/').map(Number) as [number, number]
                apply(song => setTimeSignature(song, beats, unit))
              }}
            >
              {[...new Set([...SIGNATURES, signature])].map(option => (
                <option key={option}>{option}</option>
              ))}
            </select>
          </label>
        </div>

        <h3>Tracks</h3>
        {score.tracks.map((track, index) => {
          const [staff] = track.staves
          const { program } = track.playbackInfo
          const tuning = TUNINGS.find(([, strings]) => strings.map(pitch).join() === staff!.tuning.join())?.[0] ?? 'Custom'
          return (
            <div key={`${index}-${score.tracks.length}`} role="group" aria-label={`Track ${index + 1}`} className="track-settings">
              <Field label="Name" value={track.name} onCommit={name => apply(song => renameTrack(song, index, name))} />
              {!staff!.isPercussion && (
                <div className="field-row">
                  <label className="field">
                    <span>Instrument</span>
                    <select value={program} onChange={event => apply(song => setInstrument(song, index, Number(event.target.value)))}>
                      {!INSTRUMENTS.some(([value]) => value === program) && <option value={program}>Other ({program})</option>}
                      {INSTRUMENTS.map(([value, name]) => (
                        <option key={value} value={value}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    <span>Tuning</span>
                    <select value={tuning} onChange={event => apply(song => setTuning(song, index, TUNINGS.find(([name]) => name === event.target.value)![1]))}>
                      {tuning === 'Custom' && <option disabled>Custom</option>}
                      {TUNINGS.map(([name]) => (
                        <option key={name}>{name}</option>
                      ))}
                    </select>
                  </label>
                </div>
              )}
              {score.tracks.length > 1 && (
                <button type="button" className="button outline" aria-label={`Remove ${track.name}`} onClick={() => apply(song => removeTrack(song, index))}>
                  Remove track
                </button>
              )}
            </div>
          )
        })}
        <div className="field-row">
          {(['guitar', 'bass', 'drums'] satisfies TrackKind[]).map(kind => (
            <button key={kind} type="button" className="button outline" onClick={() => apply(song => addTrack(song, kind))}>
              Add {kind}
            </button>
          ))}
        </div>
      </div>
      <div className="actions">
        <button type="button" className="button primary" onClick={onClose}>
          Done
        </button>
      </div>
    </Dialog>
  )
}
