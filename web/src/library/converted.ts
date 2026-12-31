import type { Added } from '@tabrega/shared/api'

export function savedMessage({ song, converted }: Added): string {
  const saved = `Saved ${song.title} to your library`
  return converted?.lost.length ? `${saved}. Saved without: ${converted.lost.join(', ')}.` : saved
}
