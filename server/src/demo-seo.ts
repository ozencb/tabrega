const NAME = 'Tabrega'
const HOME_TITLE = `${NAME}: self-hosted guitar tab player and library`
const DESCRIPTION = 'Free, open source web app to play, practice and collect guitar tabs on your own server: Guitar Pro and MusicXML import, speed trainer, looping, tuner, metronome and jam tracks.'

// The pages that exist for every visitor, so they can be listed. Songs are left out.
const TITLES: Record<string, string> = {
  '/': HOME_TITLE,
  '/jam': 'Jam over backing tracks',
  '/tools': 'Practice tools for guitar',
  '/tools/tuner': 'Online guitar tuner',
  '/tools/chords': 'Guitar chord finder',
  '/tools/fretboard': 'Fretboard note quiz',
  '/tools/ear': 'Ear training',
  '/tools/metronome': 'Online metronome',
}

/** `origin` is needed for the tags that take a full address. */
export function demoPage(html: string, path: string, origin: string | null): string {
  const known = Object.hasOwn(TITLES, path)
  const title = !known ? NAME : path === '/' ? HOME_TITLE : `${TITLES[path]} - ${NAME}`
  const tags = [
    `<meta name="description" content="${DESCRIPTION}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="${NAME}" />`,
    `<meta property="og:title" content="${title}" />`,
    `<meta property="og:description" content="${DESCRIPTION}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    ...(origin ? [`<meta property="og:image" content="${origin}/og.png" />`] : []),
    ...(origin && known ? [`<link rel="canonical" href="${origin}${path}" />`, `<meta property="og:url" content="${origin}${path}" />`] : []),
  ]
  return html
    .replace('<html', '<html data-demo')
    .replace(/<title>.*?<\/title>/, `<title>${title}</title>`)
    .replace('</head>', `${tags.join('\n')}\n</head>`)
    .replace('</body>', `<noscript><h1>${HOME_TITLE}</h1><p>${DESCRIPTION}</p><p><a href="https://github.com/ozencb/tabrega">Source code and install guide</a></p></noscript>\n</body>`)
}

export const robots = (origin: string | null) => `User-agent: *\nAllow: /\n${origin ? `Sitemap: ${origin}/sitemap.xml\n` : ''}`

export const sitemap = (origin: string) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${Object.keys(TITLES)
    .map(path => `<url><loc>${origin}${path}</loc></url>`)
    .join('\n')}\n</urlset>\n`
