import type { Page } from '@playwright/test'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from './helpers.ts'

const tab = (low = 'E') => `Intro
e|-0---0---1---3---|-3---1---0-------|
B|-----------------|-------------3---|
G|-----------------|-----------------|
D|-----------------|-----------------|
A|-----------------|-----------------|
${low}|-----------------|-----------------| x4`

const text = (page: Page) => page.getByLabel('Text tab')
const create = (page: Page) => page.getByRole('button', { name: 'Create and edit' })
const score = (page: Page) => page.locator('.at-surface').first()

test('pastes a tab, previews it, and opens it in the editor', async ({ page, app }) => {
  await page.goto(app.url)
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Paste a text tab' }).click()
  await expect(page).toHaveURL(/\/paste$/)
  await expect(create(page)).toBeDisabled()
  await page.getByLabel('Title').fill('Pasted "tune"')
  await text(page).fill(tab())
  await expect(score(page)).toBeVisible()
  await expect(page.getByText('Rhythm is guessed from spacing. Check it by ear.')).toBeVisible()
  await create(page).click()
  await expect(page).toHaveURL(/\/songs\/\d+\/edit/)
  await expect(page.getByRole('heading', { name: 'Edit Pasted "tune"' })).toBeVisible()
  await expect(score(page)).toBeVisible()
  const folder = join(app.library, 'Unknown artist')
  expect(readFileSync(join(folder, readdirSync(folder)[0]!), 'utf8')).toMatch(/^\/\/ Rhythm guessed from spacing\. Check it by ear\.\n[^]*0\.1\.4 0\.1\.4 1\.1\.4 3\.1\.4 \|/)
})

test('uses what is typed at the moment of saving', async ({ page, app }) => {
  await page.goto(`${app.url}/paste`)
  await text(page).fill(tab())
  await expect(create(page)).toBeEnabled()
  await page.getByLabel('Tempo').fill('77')
  await page.getByLabel('Time').selectOption('3/4')
  await create(page).click()
  await expect(page).toHaveURL(/\/songs\/\d+\/edit/)
  const saved = readFileSync(join(app.library, 'Unknown artist', 'Untitled.atex'), 'utf8')
  expect(saved).toContain('\\tempo 77')
  expect(saved).toContain('\\ts (3 4)')
})

test('takes the tuning from the labels, and lets it be changed', async ({ page, app }) => {
  await page.goto(`${app.url}/paste`)
  await text(page).fill(tab('D'))
  const tuning = page.getByLabel('Tuning')
  await expect(tuning).toHaveValue('D A D G B E')
  await tuning.fill('')
  await tuning.pressSequentially('E A D')
  await expect(tuning).toHaveValue('E A D')
  await expect(page.getByText('Write one note for each string, lowest first, like E A D G B E.')).toBeVisible()
  await expect(create(page)).toBeDisabled()
  await tuning.fill('')
  await text(page).focus()
  await expect(tuning).toHaveValue('D A D G B E')
  await tuning.fill('C G C F A D')
  await expect(create(page)).toBeEnabled()
  await create(page).click()
  await expect(page).toHaveURL(/\/songs\/\d+\/edit/)
  expect(readFileSync(join(app.library, 'Unknown artist', 'Untitled.atex'), 'utf8')).toContain('\\tuning (D4 A3 F3 C3 G2 C2)')
})

test('names what it ignored, and says when there is no tab', async ({ page, app }) => {
  await page.goto(`${app.url}/paste`)
  await text(page).fill('just some words')
  await expect(page.getByText('No tab found. Paste lines like e|--0--2--|.')).toBeVisible()
  await expect(create(page)).toBeDisabled()
  await text(page).fill(`${tab()}\n<b>one</b>\ntwo\nthree\nfour\nfive`)
  const ignored = page.getByRole('region', { name: 'Ignored' })
  await expect(ignored).toContainText('7 things were ignored:')
  await expect(ignored.getByRole('listitem')).toHaveText(['Intro', 'x4', '<b>one</b>', 'two', 'three', 'and 2 more'])
  await text(page).fill('x'.repeat(200_001))
  await expect(page.getByText('This text is too long.')).toBeVisible()
})

test('keeps the text when saving fails', async ({ page, app }) => {
  await page.goto(`${app.url}/paste`)
  await page.route('**/api/songs', route =>
    route.request().method() === 'POST' ? route.fulfill({ json: { results: [{ name: 'a.atex', error: { code: 'x', message: 'The disk is full.' } }] } }) : route.continue(),
  )
  await text(page).fill(tab())
  await create(page).click()
  await expect(page.locator('.toasts')).toContainText('The disk is full.')
  await expect(text(page)).toHaveValue(tab())
  await expect(create(page)).toBeEnabled()
})

test('fits the screen, with the preview below the text on a phone', async ({ page, app, isPhone }) => {
  await page.goto(`${app.url}/paste`)
  await text(page).fill(tab())
  await expect(score(page)).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  const [input, preview] = [(await text(page).boundingBox())!, (await page.getByRole('region', { name: 'Preview' }).boundingBox())!]
  if (isPhone) expect(preview.y).toBeGreaterThanOrEqual(input.y + input.height)
  else expect(preview.x).toBeGreaterThanOrEqual(input.x + input.width)
  await create(page).scrollIntoViewIfNeeded()
  await expect(create(page)).toBeInViewport({ ratio: 1 })
})
