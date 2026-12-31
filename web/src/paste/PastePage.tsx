import '../player/player.css'
import '../editor/editor.css'
import './paste.css'
import type { model } from '@coderline/alphatab'
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { api } from '../api.ts'
import { isDemo, NO_SAVING } from '../demo.ts'
import { SIGNATURES } from '../editor/SongSettings.tsx'
import { parseTex } from '../player/parse-song.ts'
import { ScorePlayer } from '../player/score-player.ts'
import { useChange } from '../queries.ts'
import { Icon } from '../ui/Icon.tsx'
import { parseTuning, readTab } from './read-tab.ts'
import { tabToTex } from './tab-to-tex.ts'

const READ_DELAY_MS = 300
const MAX_LENGTH = 200_000
const SHOWN_IGNORED = 5
const TEMPO = { min: 30, max: 300, usual: 120 }

interface Draft {
  text: string
  title: string
  artist: string
  /** Null to use the one found in the text. */
  tuning: string | null
  signature: string
  tempo: string
}

const EMPTY: Draft = { text: '', title: '', artist: '', tuning: null, signature: '4/4', tempo: String(TEMPO.usual) }
const nameOf = (draft: Draft) => draft.title.trim() || 'Untitled'

interface Result {
  problem?: string
  /** Lowest first, as it is typed. */
  found?: string
  ignored?: string[]
  tex?: string
}

function convert(draft: Draft): Result {
  if (!draft.text.trim()) return {}
  if (draft.text.length > MAX_LENGTH) return { problem: 'This text is too long.' }
  const tab = readTab(draft.text)
  if (!tab) return { problem: 'No tab found. Paste lines like e|--0--2--|.' }
  const found = tab.tuning.toReversed().map(string => string.replace(/\d/, '')).join(' ')
  const { ignored } = tab
  const tuning = draft.tuning?.trim() ? parseTuning(draft.tuning, tab.tuning.length) : tab.tuning
  if (!tuning) return { problem: 'Write one note for each string, lowest first, like E A D G B E.', found, ignored }
  const [beats = 4, unit = 4] = draft.signature.split('/').map(Number)
  const tempo = Number(draft.tempo)
  const tex = tabToTex(tab, {
    title: nameOf(draft),
    artist: draft.artist.trim(),
    tempo: tempo >= TEMPO.min && tempo <= TEMPO.max ? tempo : TEMPO.usual,
    signature: { beats, unit },
    tuning,
  })
  return { found, ignored, tex }
}

export function PastePage() {
  const navigate = useNavigate()
  const [draft, setDraft] = useState(EMPTY)
  const [settled, setSettled] = useState(EMPTY)
  useEffect(() => {
    const timer = setTimeout(() => setSettled(draft), READ_DELAY_MS)
    return () => clearTimeout(timer)
  }, [draft])

  const { problem, found, ignored = [], tex } = useMemo(() => convert(settled), [settled])
  const score = useMemo(() => {
    const parsed = tex === undefined ? null : parseTex(tex)
    return parsed && 'score' in parsed ? parsed.score : null
  }, [tex])

  const create = useChange(
    async ({ name, tex }: { name: string; tex: string }) => {
      const [result] = (await api.upload([new File([tex], `${name}.atex`)])).results
      if (!result || result.error) throw new Error(result?.error?.message ?? 'The song could not be saved.')
      return result.song
    },
    song => void navigate(`/songs/${song.id}/edit`),
  )

  function submit(event: FormEvent) {
    event.preventDefault()
    // The preview may be a moment behind what was typed.
    const { tex } = convert(draft)
    if (tex !== undefined && !isDemo) create.mutate({ name: nameOf(draft), tex })
    else setSettled(draft)
  }

  const field = (name: Exclude<keyof Draft, 'tuning'>) => ({
    value: draft[name],
    onChange: (event: { target: { value: string } }) => setDraft({ ...draft, [name]: event.target.value }),
  })

  return (
    <div className="page">
      <header className="topbar">
        <Link className="button" to="/" aria-label="Back to library" title="Back to library">
          <Icon name="back" />
        </Link>
        <h1 className="grow">Paste a text tab</h1>
      </header>
      <main className="paste">
        <form onSubmit={submit}>
          <div className="field-row">
            <label className="field">
              <span>Title</span>
              <input {...field('title')} maxLength={200} autoComplete="off" />
            </label>
            <label className="field">
              <span>Artist</span>
              <input {...field('artist')} maxLength={200} autoComplete="off" />
            </label>
          </div>
          <div className="field-row">
            <label className="field paste-tuning">
              <span>Tuning</span>
              <input
                value={draft.tuning ?? found ?? ''}
                onChange={event => setDraft({ ...draft, tuning: event.target.value })}
                onBlur={() => draft.tuning?.trim() === '' && setDraft({ ...draft, tuning: null })}
                maxLength={60}
                autoComplete="off"
                spellCheck={false}
              />
            </label>
            <label className="field">
              <span>Time</span>
              <select {...field('signature')}>
                {SIGNATURES.map(option => (
                  <option key={option}>{option}</option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Tempo</span>
              <input {...field('tempo')} type="number" min={TEMPO.min} max={TEMPO.max} required />
            </label>
          </div>
          <label className="field paste-text">
            <span>Text tab</span>
            <textarea {...field('text')} wrap="off" spellCheck={false} autoCapitalize="off" autoCorrect="off" autoFocus placeholder={'e|--0--2--|\nB|--1--3--|\n...'} />
          </label>
          <div className="actions">
            <Link className="button outline" to="/">
              Cancel
            </Link>
            <button type="submit" className="button primary" disabled={isDemo || !score || create.isPending} title={isDemo ? NO_SAVING : undefined}>
              Create and edit
            </button>
          </div>
        </form>
        <div className="paste-result">
          <div role="status">
            {problem && <p className="problem">{problem}</p>}
            {tex !== undefined && !score && <p className="problem">This tab could not be drawn.</p>}
            {score && <p className="muted">Rhythm is guessed from spacing. Check it by ear.</p>}
          </div>
          {ignored.length > 0 && (
            <section className="problem" aria-label="Ignored">
              {ignored.length === 1 ? '1 thing was ignored:' : `${ignored.length} things were ignored:`}
              <ul>
                {ignored.slice(0, SHOWN_IGNORED).map((item, index) => (
                  <li key={index}>{item}</li>
                ))}
                {ignored.length > SHOWN_IGNORED && <li>{`and ${ignored.length - SHOWN_IGNORED} more`}</li>}
              </ul>
            </section>
          )}
          {score && <Preview score={score} />}
        </div>
      </main>
    </div>
  )
}

function Preview({ score }: { score: model.Score }) {
  const scroller = useRef<HTMLElement>(null)
  const host = useRef<HTMLDivElement>(null)
  const [player, setPlayer] = useState<ScorePlayer | null>(null)
  useEffect(() => {
    // Nothing is played here, so the sounds are not loaded.
    const next = new ScorePlayer(host.current!, scroller.current!, { ownSounds: true })
    setPlayer(next)
    return () => next.destroy()
  }, [])
  useEffect(() => player?.showScore(score), [player, score])

  return (
    <section className="score-sheet" ref={scroller} aria-label="Preview">
      <div className="score" ref={host} />
    </section>
  )
}
