import { expect, test } from 'vitest'
import { resolveLink, songUrl } from '../src/links.ts'

test.each([
  ['https://github.com/o/r', 'collection', 'https://raw.githubusercontent.com/o/r/HEAD/collection.json'],
  ['  https://github.com/o/r.git ', 'collection', 'https://raw.githubusercontent.com/o/r/HEAD/collection.json'],
  ['https://www.github.com/o/r/', 'collection', 'https://raw.githubusercontent.com/o/r/HEAD/collection.json'],
  ['https://github.com/o/r/blob/main/a%20b/c.atex', 'file', 'https://raw.githubusercontent.com/o/r/main/a%20b/c.atex'],
  ['https://github.com/o/r/blob/main/x/collection.json', 'collection', 'https://raw.githubusercontent.com/o/r/main/x/collection.json'],
  ['https://x.test/y/collection.json?v=1', 'collection', 'https://x.test/y/collection.json?v=1'],
  ['http://x.test/Song.ATEX#top', 'file', 'http://x.test/Song.ATEX'],
])('resolves %s', (input, kind, url) => {
  expect(resolveLink(input)).toEqual({ kind, url })
})

test.each(['ftp://x/a.atex', 'file:///etc/passwd.json', 'https://x.test/', 'nope', '', 'https://github.com/o', 'https://u:p@x.test/a.atex'])(
  'rejects %j',
  input => {
    expect(() => resolveLink(input)).toThrow(expect.objectContaining({ code: 'unsupported-link' }))
  },
)

test('song paths are encoded, so special characters survive', () => {
  expect(songUrl('https://x.test/t/collection.json?v=1', 'My songs/#1 100%?.atex')).toBe('https://x.test/t/My%20songs/%231%20100%25%3F.atex')
})
