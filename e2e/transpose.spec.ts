import type { Page } from '@playwright/test'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, songs, test, tex, type TestApp } from './helpers.ts'

const dialog = (page: Page) => page.getByRole('dialog', { name: 'Transpose or retune' })

async function openDialog(page: Page, app: TestApp, text: string) {
  await app.add('a.atex', text)
  await page.goto(app.url)
  await songs(page).first().getByRole('button', { name: /^Options for/ }).click()
  await page.getByRole('button', { name: 'Transpose or retune' }).or(page.getByRole('menuitem', { name: 'Transpose or retune' })).click()
}

test('a song is saved in another key and tuning, and the original stays', async ({ page, app }) => {
  const original = tex('A')
  await openDialog(page, app, original)
  await expect(dialog(page).getByRole('button', { name: 'Save as new song' })).toBeDisabled()
  await dialog(page).getByLabel('Key').selectOption('Down 2 semitones')
  await expect(dialog(page).getByLabel('Title of the new song')).toHaveValue('A (down 2)')
  await dialog(page).getByLabel('Tuning').first().selectOption('Whole step down')
  await dialog(page).getByRole('button', { name: 'Save as new song' }).click()
  await expect(page.getByRole('heading', { name: 'A (down 2)' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Play' })).toBeEnabled({ timeout: 10_000 })
  expect(readFileSync(join(app.library, 'a.atex'), 'utf8')).toBe(original)
  const [saved] = readdirSync(join(app.library, 'Traditional'))
  const text = readFileSync(join(app.library, 'Traditional', saved!), 'utf8')
  expect(text).toContain('(D4 A3 F3 C3 G2 D2)')
  // The same shift in key and tuning leaves every fret of that track alone.
  const notes = (content: string) => content.split('\\track')[1]!.match(/\d+\.\d+\.\d+/g)
  expect(notes(text)).toEqual(notes(original))
})

test('says which bar does not fit, and saves nothing', async ({ page, app }) => {
  await openDialog(page, app, '\\title "Low"\n3.5.1 | 0.6.1 |')
  await dialog(page).getByLabel('Key').selectOption('Down 1 semitone')
  await dialog(page).getByRole('button', { name: 'Save as new song' }).click()
  await expect(dialog(page).getByRole('alert')).toContainText('Bar 2')
  await expect(dialog(page).getByRole('alert')).toBeInViewport({ ratio: 1 })
  expect(await app.call('GET', '/api/songs')).toHaveLength(1)
})
