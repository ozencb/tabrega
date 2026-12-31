export const THEMES = [
  ['songbook', 'Songbook'],
  ['gruvbox', 'Gruvbox'],
  ['catppuccin', 'Catppuccin'],
  ['nord', 'Nord'],
  ['solarized', 'Solarized'],
] as const

export type ThemeName = (typeof THEMES)[number][0]
export type Mode = 'system' | 'light' | 'dark'

export interface Settings {
  theme: ThemeName
  mode: Mode
  leftHanded: boolean
  /** Whether the player's neck also shows the rest of the bar. */
  wholeBar: boolean
}

const KEY = 'settings'
/** Where earlier versions kept the light or dark choice. */
const OLD_KEY = 'theme'

const MODES: Mode[] = ['system', 'light', 'dark']

export function parseSettings(stored: string | null, legacyTheme: string | null): Settings {
  let saved: Partial<Settings> = {}
  try {
    saved = JSON.parse(stored ?? 'null') ?? { mode: legacyTheme as Mode }
  } catch {
    // Unreadable settings are the same as none.
  }
  return {
    theme: THEMES.find(([name]) => name === saved.theme)?.[0] ?? 'songbook',
    mode: MODES.find(mode => mode === saved.mode) ?? 'system',
    leftHanded: saved.leftHanded === true,
    wholeBar: saved.wholeBar === true,
  }
}

/** A browser can refuse storage, and settings are not worth a blank page. */
export function savedSettings(): Settings {
  try {
    return parseSettings(localStorage.getItem(KEY), localStorage.getItem(OLD_KEY))
  } catch {
    return parseSettings(null, null)
  }
}

export function applySettings(settings: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings))
    localStorage.removeItem(OLD_KEY)
  } catch {
    // They still apply until the page is closed.
  }
  const root = document.documentElement
  root.dataset.theme = settings.theme
  if (settings.mode === 'system') delete root.dataset.mode
  else root.dataset.mode = settings.mode
  root.toggleAttribute('data-left-handed', settings.leftHanded)
  root.toggleAttribute('data-whole-bar', settings.wholeBar)
  window.dispatchEvent(new Event('themechange'))
}

/** Whether necks are drawn for a left-handed guitar. Kept on the page, so every neck follows a change at once. */
export const isLeftHanded = (): boolean => document.documentElement.hasAttribute('data-left-handed')

export const isWholeBarShown = (): boolean => document.documentElement.hasAttribute('data-whole-bar')

/** Calls back when the visible theme changes, by choice or by the system. */
export function onThemeChange(callback: () => void): () => void {
  const system = matchMedia('(prefers-color-scheme: dark)')
  system.addEventListener('change', callback)
  window.addEventListener('themechange', callback)
  return () => {
    system.removeEventListener('change', callback)
    window.removeEventListener('themechange', callback)
  }
}
