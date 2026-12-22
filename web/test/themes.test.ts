import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { THEMES } from '../src/theme.ts'

const css = readFileSync(new URL('../src/themes.css', import.meta.url), 'utf8')
const TOKENS = ['bg', 'paper', 'ink', 'muted', 'line', 'accent', 'on-accent', 'soft', 'danger', 'on-danger']
const PAIRS = [
  ...['ink', 'muted', 'accent'].flatMap(text => ['bg', 'paper', 'soft'].map(back => [text, back])),
  ['on-accent', 'accent'],
  ['on-danger', 'danger'],
  ['danger', 'paper'],
]

function colors(theme: string): [Record<string, string>, Record<string, string>] {
  const block = new RegExp(`\\[data-theme='${theme}'\\][^{]*\\{([^}]*)\\}`).exec(css)?.[1] ?? ''
  const modes: [Record<string, string>, Record<string, string>] = [{}, {}]
  for (const [, name, light, dark] of block.matchAll(/--([\w-]+):\s*light-dark\((#\w{6}),\s*(#\w{6})\)/g)) {
    modes[0][name!] = light!
    modes[1][name!] = dark!
  }
  return modes
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map(at => {
    const value = parseInt(hex.slice(at, at + 2), 16) / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}

const contrast = (a: string, b: string) => {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (high! + 0.05) / (low! + 0.05)
}

describe.each(THEMES)('%s theme', name => {
  it.each(['light', 'dark'])('has every colour and readable text in %s mode', mode => {
    const set = colors(name)[mode === 'light' ? 0 : 1]
    expect(Object.keys(set).sort()).toEqual([...TOKENS].sort())
    const faint = PAIRS.filter(([text, back]) => contrast(set[text!]!, set[back!]!) < 4.5)
    expect(faint).toEqual([])
  })
})
