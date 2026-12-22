import { createContext, use, useMemo, useState, type ReactNode } from 'react'
import { useKeys } from '../keys.ts'
import { SettingsDialog } from './SettingsDialog.tsx'
import { ShortcutsDialog } from './ShortcutsDialog.tsx'

interface Popups {
  openSettings(): void
  openShortcuts(): void
}

const PopupsContext = createContext<Popups>({ openSettings() {}, openShortcuts() {} })

export const usePopups = () => use(PopupsContext)

/** Popups that open from every screen, without leaving it. */
export function PopupsProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState<'settings' | 'shortcuts' | null>(null)
  const popups = useMemo(() => ({ openSettings: () => setOpen('settings'), openShortcuts: () => setOpen('shortcuts') }), [])
  useKeys({ ',': popups.openSettings, '?': popups.openShortcuts })
  const close = () => setOpen(null)

  return (
    <PopupsContext value={popups}>
      {children}
      {open === 'settings' && <SettingsDialog onClose={close} onShortcuts={popups.openShortcuts} />}
      {open === 'shortcuts' && <ShortcutsDialog onClose={close} />}
    </PopupsContext>
  )
}
