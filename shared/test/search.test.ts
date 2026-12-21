import { expect, test } from 'vitest'
import { matchesSearch, searchText } from '../src/search.ts'

const tarrega = searchText('Lágrima', 'Francisco Tárrega')

test.each(['tarrega', 'TÁRREGA', 'lagrima francisco', '  tarrega  lag ', ''])('%j finds Tárrega', query => {
  expect(matchesSearch(tarrega, query)).toBe(true)
})

test.each(['tarrega x', '100%', '_'])('%j does not', query => {
  expect(matchesSearch(tarrega, query)).toBe(false)
})

test('handles Turkish letters and does not match across fields', () => {
  expect(matchesSearch(searchText('Işık İnce'), 'isik ince')).toBe(true)
  expect(matchesSearch(searchText('ab', 'cd'), 'bcd')).toBe(false)
})
