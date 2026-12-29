import { isDemo } from '../demo.ts'
import { SHORTCUTS } from '../keys.ts'
import { Dialog } from './Dialog.tsx'

export function ShortcutsDialog({ onClose }: { onClose(): void }) {
  return (
    <Dialog title="Keyboard shortcuts" onClose={onClose}>
      {[...new Set(SHORTCUTS.map(shortcut => shortcut.where))].map(where => (
        <section className="shortcuts" key={where}>
          <h3>{where}</h3>
          <dl>
            {SHORTCUTS.filter(shortcut => shortcut.where === where && !(isDemo && shortcut.does === 'Add songs')).map(({ keys, does }) => (
              <div key={does}>
                <dt>
                  <kbd>{keys}</kbd>
                </dt>
                <dd>{does}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
      <div className="actions">
        <button type="button" className="button primary" onClick={onClose}>
          Done
        </button>
      </div>
    </Dialog>
  )
}
