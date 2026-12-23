import { STYLES } from './backing.ts'
import { MAX_BARS, MAX_TITLE, TEMPO, type StyleId } from './chart.ts'
import { changeKey, changeStyle, type Draft, type Problems } from './draft.ts'
import { keyName, SCALES, type ScaleId } from './theory.ts'

interface Props {
  draft: Draft
  problems: Problems | null
  onChange(draft: Draft): void
}

const KEYS = Array.from({ length: 12 }, (_, key) => key)

export function Builder({ draft, problems, onChange }: Props) {
  const { bars } = draft
  const setBar = (index: number, text: string) => onChange({ ...draft, bars: bars.map((bar, i) => (i === index ? text : bar)) })
  const wrongBar = problems?.bars.findIndex(Boolean) ?? -1
  const messages = [problems?.title, problems?.tempo, wrongBar >= 0 && `Bar ${wrongBar + 1}: ${problems!.bars[wrongBar]}`].filter(Boolean)

  return (
    <main className="builder">
      <div className="builder-fields">
        <label className="field title">
          <span>Title</span>
          <input value={draft.title} maxLength={MAX_TITLE} aria-invalid={!!problems?.title} onChange={event => onChange({ ...draft, title: event.target.value })} />
        </label>
        <label className="field">
          <span>Key</span>
          <select value={draft.key} onChange={event => onChange(changeKey(draft, Number(event.target.value)))}>
            {KEYS.map(key => (
              <option key={key} value={key}>
                {keyName(key, draft.scale)}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Scale</span>
          <select value={draft.scale} onChange={event => onChange({ ...draft, scale: event.target.value as ScaleId })}>
            {SCALES.map(({ id, name }) => (
              <option key={id} value={id}>
                {`${keyName(draft.key, id)} ${name}`}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Style</span>
          <select value={draft.style} onChange={event => onChange(changeStyle(draft, event.target.value as StyleId))}>
            {Object.values(STYLES).map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Tempo</span>
          <input
            type="number"
            min={TEMPO.min}
            max={TEMPO.max}
            value={draft.tempo}
            aria-invalid={!!problems?.tempo}
            onChange={event => onChange({ ...draft, tempo: event.target.value })}
          />
        </label>
      </div>
      <p className="muted" id="bars-help">
        One chord for each bar, or two with a space between them. An empty bar repeats the chord before it.
      </p>
      <ol className="builder-bars">
        {bars.map((bar, index) => (
          <li key={index}>
            <input
              aria-label={`Bar ${index + 1}`}
              aria-describedby="bars-help"
              aria-invalid={!!problems?.bars[index]}
              value={bar}
              maxLength={40}
              autoCapitalize="off"
              autoComplete="off"
              spellCheck={false}
              onChange={event => setBar(index, event.target.value)}
            />
          </li>
        ))}
      </ol>
      <div className="builder-size">
        <button type="button" className="button outline" disabled={bars.length >= MAX_BARS} onClick={() => onChange({ ...draft, bars: [...bars, ''] })}>
          Add bar
        </button>
        <button type="button" className="button outline" disabled={bars.length <= 1} onClick={() => onChange({ ...draft, bars: bars.slice(0, -1) })}>
          Remove bar
        </button>
      </div>
      <div aria-live="polite">
        {messages.map(message => (
          <p key={String(message)} className="problem">
            {message}
          </p>
        ))}
      </div>
    </main>
  )
}
