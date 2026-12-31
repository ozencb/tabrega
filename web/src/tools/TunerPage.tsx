import './tools.css'
import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { pitch, TUNINGS } from '../editor/tunings.ts'
import { useKeys } from '../keys.ts'
import { Icon } from '../ui/Icon.tsx'
import { IconButton } from '../ui/IconButton.tsx'
import { usePopups } from '../ui/popups.tsx'
import { Tuner } from './Tuner.tsx'

const KEY = 'tabrega-tuner-tuning'

function savedTuning(): string | null {
  try {
    return localStorage.getItem(KEY)
  } catch {
    return null
  }
}

export function TunerPage() {
  const navigate = useNavigate()
  const { openSettings } = usePopups()
  const [chosen, setChosen] = useState(savedTuning)
  const [name, notes] = TUNINGS.find(([other]) => other === chosen) ?? TUNINGS[0]!
  const strings = useMemo(() => notes.map(pitch), [notes])
  useKeys({ Escape: () => void navigate('/tools') })

  const choose = (next: string) => {
    try {
      localStorage.setItem(KEY, next)
    } catch {
      // It still applies until the page is closed.
    }
    setChosen(next)
  }

  return (
    <div className="page">
      <header className="topbar">
        <Link className="button" to="/tools" aria-label="Back to tools" title="Back to tools">
          <Icon name="back" />
        </Link>
        <h1 className="grow">Tuner</h1>
        <IconButton icon="settings" label="Settings" onClick={openSettings} />
      </header>
      <main className="tools">
        <label className="field">
          <span>Tuning</span>
          <select value={name} onChange={event => choose(event.target.value)}>
            {TUNINGS.map(([other]) => (
              <option key={other}>{other}</option>
            ))}
          </select>
        </label>
        <Tuner key={name} strings={strings} />
      </main>
    </div>
  )
}
