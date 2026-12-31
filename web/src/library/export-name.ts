const MAX_NAME_LENGTH = 100

/** Titles come from song files, so anything that could form a path or disguise the name goes. */
export function exportName({ title, artist }: { title: string; artist: string }, extension: string): string {
  const safe = [artist, title]
    .map(part =>
      part
        .replace(/[\\/:*?"<>|\p{Cc}\p{Cf}]/gu, ' ')
        .replace(/\s+/g, ' ')
        .replace(/^[ .]+|[ .]+$/g, ''),
    )
    .filter(Boolean)
    .join(' - ')
  return `${[...safe].slice(0, MAX_NAME_LENGTH).join('').trimEnd() || 'song'}${extension}`
}
