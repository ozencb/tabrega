/** Below this width the whole neck does not fit. */
const NARROW = '(max-width: 931px)'

export const isNarrow = (): boolean => matchMedia(NARROW).matches

export function watchWidth(changed: () => void): () => void {
  const narrow = matchMedia(NARROW)
  narrow.addEventListener('change', changed)
  return () => narrow.removeEventListener('change', changed)
}
