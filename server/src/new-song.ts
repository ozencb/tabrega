export function blankSong(title: string, artist: string): string {
  return `\\title ${JSON.stringify(title)}
\\artist ${JSON.stringify(artist)}
\\tempo 120
\\track "Guitar"
\\tuning (E4 B3 G3 D3 A2 E2)

r.1 |
`
}
