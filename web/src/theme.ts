export type Theme = 'system' | 'light' | 'dark'

const KEY = 'theme'

export function savedTheme(): Theme {
  const value = localStorage.getItem(KEY)
  return value === 'light' || value === 'dark' ? value : 'system'
}

export function applyTheme(theme: Theme): void {
  if (theme === 'system') {
    localStorage.removeItem(KEY)
    delete document.documentElement.dataset.theme
  } else {
    localStorage.setItem(KEY, theme)
    document.documentElement.dataset.theme = theme
  }
  window.dispatchEvent(new Event('themechange'))
}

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
