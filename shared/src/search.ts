const fold = (value: string) =>
  value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replaceAll('ı', 'i')

export const searchText = (...fields: string[]): string => fields.map(fold).join('\n')

export const searchTerms = (query: string): string[] => fold(query).split(/\s+/).filter(Boolean)

export const matchesSearch = (text: string, query: string): boolean => searchTerms(query).every(term => text.includes(term))
