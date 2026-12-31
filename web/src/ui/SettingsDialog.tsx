import { useState } from 'react'
import { applySettings, savedSettings, THEMES, type Mode, type Settings } from '../theme.ts'
import { Dialog } from './Dialog.tsx'

const MODES: [Mode, string][] = [
  ['system', 'System'],
  ['light', 'Light'],
  ['dark', 'Dark'],
]

export function SettingsDialog({ onClose, onShortcuts }: { onClose(): void; onShortcuts(): void }) {
  const [settings, setSettings] = useState(savedSettings)
  const change = (part: Partial<Settings>) => {
    const next = { ...settings, ...part }
    applySettings(next)
    setSettings(next)
  }

  return (
    <Dialog title="Settings" onClose={onClose}>
      <fieldset className="options">
        <legend>Theme</legend>
        {THEMES.map(([value, label]) => (
          <label key={value}>
            <input type="radio" name="theme" checked={settings.theme === value} onChange={() => change({ theme: value })} />
            <span className="grow">{label}</span>
            <span className="swatch" data-theme={value} aria-hidden="true">
              <i />
              <i />
            </span>
          </label>
        ))}
      </fieldset>
      <fieldset className="options">
        <legend>Mode</legend>
        {MODES.map(([value, label]) => (
          <label key={value}>
            <input type="radio" name="mode" checked={settings.mode === value} onChange={() => change({ mode: value })} />
            <span className="grow">{label}</span>
          </label>
        ))}
      </fieldset>
      <fieldset className="options">
        <legend>Neck</legend>
        <label>
          <input type="checkbox" checked={settings.leftHanded} onChange={event => change({ leftHanded: event.target.checked })} />
          <span className="grow">Left-handed</span>
        </label>
        <label>
          <input type="checkbox" checked={settings.wholeBar} onChange={event => change({ wholeBar: event.target.checked })} />
          <span className="grow">Show the whole bar while playing a song</span>
        </label>
      </fieldset>
      <div className="actions">
        <button type="button" className="button" onClick={onShortcuts}>
          Keyboard shortcuts
        </button>
        <button type="button" className="button primary" onClick={onClose}>
          Done
        </button>
      </div>
    </Dialog>
  )
}
