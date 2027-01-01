import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { expect, odeToJoyXml, songs, test, tex, type TestApp } from './helpers.ts'

const text = (page: Page) => page.getByRole('textbox', { name: 'Song text' })
const score = (page: Page) => page.locator('.score')

async function open(page: Page, app: TestApp, content = '\\title "Riff"\n\\artist "Me"\n1.1.4 2.1.4 3.1.4 4.1.4 |\n') {
  await app.add('a.atex', content)
  const [{ id }] = await app.call('GET', '/api/songs')
  await page.goto(`${app.url}/songs/${id}/edit`)
  await page.getByRole('button', { name: 'Text' }).click()
  await expect(text(page)).toContainText('\\title')
  return { id, file: join(app.library, 'a.atex') }
}

/** Puts the cursor at the end of a line, counted from 1. */
async function endOfLine(page: Page, line: number) {
  await page.locator('.cm-line').nth(line - 1).click()
  await page.keyboard.press('End')
}

test('editing updates the score, and saving writes the file', async ({ page, app }) => {
  const { file } = await open(page, app)
  await expect(score(page).getByText('12', { exact: true })).toHaveCount(0)
  await endOfLine(page, 3)
  await page.keyboard.type(' 12.1.4 12.1.4 12.1.4 12.1.4 |')
  // Only rows on screen are drawn, and on a phone the new bar can be below the edge.
  await expect(async () => {
    await page.locator('.score-sheet').evaluate(sheet => sheet.scrollTo(0, sheet.scrollHeight))
    await expect(score(page).getByText('12', { exact: true }).first()).toBeAttached({ timeout: 500 })
  }).toPass({ timeout: 5000 })
  await expect(page.getByText('Unsaved changes')).toBeVisible()
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.locator('.toasts')).toContainText('Saved')
  expect(readFileSync(file, 'utf8')).toBe('\\title "Riff"\n\\artist "Me"\n1.1.4 2.1.4 3.1.4 4.1.4 | 12.1.4 12.1.4 12.1.4 12.1.4 |\n')
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeDisabled()
  await endOfLine(page, 3)
  await page.keyboard.type(' 7.1.1 |')
  await page.keyboard.press('ControlOrMeta+s')
  await expect.poll(() => readFileSync(file, 'utf8')).toContain('7.1.1')
})

test('mistakes are located, the last good score stays, and they can be saved', async ({ page, app }) => {
  const { file } = await open(page, app)
  await expect(score(page).getByText('4', { exact: true }).first()).toBeAttached({ timeout: 10_000 })
  await endOfLine(page, 3)
  await page.keyboard.type(' 1.9.4 |')
  const problem = page.getByText('Line 3, column 29: Note string is out of range')
  await expect(problem).toBeVisible()
  await expect(page.locator('.cm-lint-marker-error')).toHaveCount(1)
  await expect(score(page).getByText('4', { exact: true }).first()).toBeAttached()
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.locator('.toasts')).toContainText('Saved with errors')
  expect(readFileSync(file, 'utf8')).toContain('1.9.4')
  await endOfLine(page, 3)
  for (let i = 0; i < ' 1.9.4 |'.length; i++) await page.keyboard.press('Backspace')
  await expect(problem).toHaveCount(0)
})

test('leaving with changes asks first', async ({ page, app }) => {
  await open(page, app)
  await endOfLine(page, 3)
  await page.keyboard.type(' ')
  await page.getByRole('link', { name: 'Back to player' }).click()
  const dialog = page.getByRole('dialog', { name: 'Leave without saving?' })
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(text(page)).toBeVisible()
  let asked = false
  page.once('dialog', async browserDialog => {
    asked = browserDialog.type() === 'beforeunload'
    await browserDialog.dismiss()
  })
  await page.close({ runBeforeUnload: true })
  await expect.poll(() => asked).toBe(true)
  await page.getByRole('link', { name: 'Back to player' }).click()
  await dialog.getByRole('button', { name: 'Discard changes' }).click()
  await expect(page.getByRole('toolbar', { name: 'Playback' })).toBeVisible()
})

test('a file changed on disk is never overwritten', async ({ page, app }) => {
  const { file } = await open(page, app)
  await endOfLine(page, 3)
  await page.keyboard.type(' 9.1.1 |')
  writeFileSync(file, '\\title "From disk"\n0.1.1 |\n')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'This song changed on disk' })
  await dialog.getByRole('button', { name: 'Save as new song' }).click()
  await expect(page.locator('.toasts')).toContainText('Saved as a new song')
  await expect(text(page)).toContainText('9.1.1')
  expect(readFileSync(file, 'utf8')).toContain('From disk')
  expect(await app.call('GET', '/api/songs')).toHaveLength(2)
})

test('the version on disk can be loaded instead', async ({ page, app }) => {
  const { file } = await open(page, app)
  await endOfLine(page, 3)
  await page.keyboard.type(' 9.1.1 |')
  writeFileSync(file, '\\title "From disk"\n0.1.1 |\n')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Load the version on disk' }).click()
  await expect(text(page)).toContainText('From disk')
  await expect(text(page)).not.toContainText('9.1.1')
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeDisabled()
})

test('Windows line endings and a byte order mark survive an edit', async ({ page, app }) => {
  const { file } = await open(page, app, '\uFEFF\\title "Win"\r\n1.1.1 |\r\n')
  await endOfLine(page, 2)
  await page.keyboard.type(' 2.1.1 |')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.locator('.toasts')).toContainText('Saved')
  expect(readFileSync(file, 'utf8')).toBe('\uFEFF\\title "Win"\r\n1.1.1 | 2.1.1 |\r\n')
})

test('files that are not UTF-8 are not opened for editing', async ({ page, app }) => {
  await app.add('a.atex', '\\title "x"\n1.1.1 |')
  writeFileSync(join(app.library, 'a.atex'), Buffer.from('\\title "Caf\xe9"\n1.1.1 |', 'latin1'))
  await app.call('POST', '/api/library/rescan')
  const [{ id }] = await app.call('GET', '/api/songs')
  await page.goto(`${app.url}/songs/${id}/edit`)
  await expect(page.getByText('not saved as UTF-8')).toBeVisible()
})

test('a linked song is copied before editing, and MusicXML cannot be edited', async ({ page, app, site }) => {
  await app.call('POST', '/api/sources', { url: site.setCollection('Remote', [{ path: 'x.atex', title: 'Far away', content: tex('Far away') }]) })
  await app.add('b.musicxml', odeToJoyXml)
  await page.goto(app.url)
  await songs(page).getByRole('link', { name: /Ode to Joy/ }).click()
  await expect(page.getByRole('toolbar')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Edit' })).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Edit' })).toHaveCount(0)
  await page.getByRole('link', { name: 'Back to library' }).click()
  await songs(page).getByRole('link', { name: /Far away/ }).click()
  await page.getByRole('button', { name: 'Edit' }).click()
  await page.getByRole('dialog', { name: 'Save a copy to edit' }).getByRole('button', { name: 'Save copy and edit' }).click()
  await page.getByRole('button', { name: 'Text' }).click()
  await expect(text(page)).toContainText('Far away')
})

test('new songs open in the editor, and other tracks can be shown', async ({ page, app }) => {
  await page.goto(app.url)
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByRole('menuitem', { name: 'New blank song' }).click()
  await page.getByRole('dialog').getByLabel('Title').fill('My riff')
  await page.getByRole('dialog').getByRole('button', { name: 'Create song' }).click()
  await page.getByRole('button', { name: 'Text' }).click()
  await expect(text(page)).toContainText('\\title "My riff"')
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.insertText(tex('Two tracks'))
  await page.getByRole('combobox', { name: 'Track shown' }).selectOption('Bass')
  await expect(score(page).getByText('Bass').first()).toBeAttached()
})

test('losing the network for a moment keeps unsaved text', async ({ page, app, context }) => {
  await open(page, app)
  await endOfLine(page, 3)
  await page.keyboard.type(' 11.1.1 |')
  await context.setOffline(true)
  await page.waitForTimeout(300)
  await context.setOffline(false)
  await page.waitForTimeout(700)
  await expect(text(page)).toContainText('11.1.1')
  await expect(page.getByText('Unsaved changes')).toBeVisible()
})

test('a track added in the editor shows up in the player', async ({ page, app }) => {
  const { id } = await open(page, app)
  await page.goto(`${app.url}/songs/${id}`)
  await page.getByRole('link', { name: 'Edit' }).click()
  await endOfLine(page, 3)
  await page.keyboard.press('Enter')
  await page.keyboard.insertText('\\track "Second"\n0.1.1 |')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.locator('.toasts')).toContainText('Saved')
  await page.getByRole('link', { name: 'Back to player' }).click()
  await page.getByRole('button', { name: 'Tracks' }).click()
  await expect(page.getByRole('button', { name: 'Mute Second' })).toBeVisible()
})

test('a wide screen has one row above the score, and a narrow one keeps the track in its own', async ({ page, app, isPhone }) => {
  await app.add('a.atex', tex('Ode to Joy'))
  const [song] = await app.call('GET', '/api/songs')
  await page.goto(`${app.url}/songs/${song.id}/edit`)
  await expect(page.getByRole('heading', { name: 'Edit Ode to Joy' })).toBeVisible()
  const track = page.getByRole('combobox', { name: 'Track shown' })
  await expect(track).toBeVisible()
  await expect(page.getByRole('banner').getByRole('combobox', { name: 'Track shown' })).toHaveCount(isPhone ? 0 : 1)
  await expect(page.getByRole('banner').getByRole('button', { name: 'Song settings' })).toHaveCount(isPhone ? 0 : 1)
})
