import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { expect, test, type TestApp } from './helpers.ts'

const simple = '\\title "Riff" // mine\n\\tempo 120\n\\track "G"\n\\tuning (E4 B3 G3 D3 A2 E2)\n5.1.4 7.1.4 8.1.4 r.4 | 3.3.1 |\n'

async function open(page: Page, app: TestApp, content = simple) {
  await app.add('a.atex', content)
  const [{ id }] = await app.call('GET', '/api/songs')
  await page.goto(`${app.url}/songs/${id}/edit`)
  await expect(page.getByRole('button', { name: 'Play' })).toBeEnabled({ timeout: 10_000 })
  const file = join(app.library, 'a.atex')
  const save = async () => {
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByText('All changes saved')).toBeVisible()
    return readFileSync(file, 'utf8')
  }
  return { id, save }
}
const place = (page: Page) => page.getByRole('status', { name: 'Selected place' })
const tool = (page: Page, name: string) => page.getByRole('toolbar', { name: 'Editing' }).getByRole('button', { name, exact: true })

/** Clicks the tab where a fret number is drawn, optionally some strings lower. */
async function clickFret(page: Page, fret: string, stringsLower = 0) {
  await expect(page.locator('.edit-cell')).toBeVisible()
  const number = page.locator('.score svg text', { hasText: new RegExp(`^${fret}$`) }).last()
  const box = (await number.boundingBox())!
  const cell = (await page.locator('.edit-cell').boundingBox())!
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2 + stringsLower * cell.height)
}

test('text is hidden at first, and the choice is remembered', async ({ page, app }) => {
  await open(page, app)
  const text = page.getByRole('textbox', { name: 'Song text' })
  await expect(text).toBeHidden()
  await page.getByRole('button', { name: 'Text' }).click()
  await expect(text).toBeVisible()
  await page.reload()
  await expect(text).toBeVisible()
  await page.getByRole('button', { name: 'Text' }).click()
  await expect(text).toBeHidden()
})

test('clicking a string and typing a fret changes only that note', async ({ page, app }) => {
  const { save } = await open(page, app)
  await clickFret(page, '7')
  await expect(place(page)).toHaveText('Bar 1, beat 2, string 1')
  await page.keyboard.type('12')
  await expect(page.locator('.score svg text', { hasText: /^12$/ }).first()).toBeAttached()
  await clickFret(page, '8', 1)
  await expect(place(page)).toHaveText('Bar 1, beat 3, string 2')
  await page.keyboard.type('9')
  expect(await save()).toBe(simple.replace('7.1.4 8.1.4', '12.1.4 (8.1 9.2).4'))
})

test('a riff can be written with the keyboard alone', async ({ page, app }) => {
  const { save } = await open(page, app, '\\title "New"\n\\tuning (E4 B3 G3 D3 A2 E2)\nr.1 |\n')
  await tool(page, 'Quarter note').click()
  for (const key of ['0', 'ArrowRight', '3', 'ArrowRight', 'ArrowDown', '5', 'ArrowRight', '7', 'ArrowRight', '1']) await page.keyboard.press(key)
  await expect(place(page)).toHaveText('Bar 2, beat 1, string 2')
  await page.keyboard.press('Delete')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('Delete')
  expect(await save()).toBe('\\title "New"\n\\tuning (E4 B3 G3 D3 A2 E2)\n0.1.4 3.1.4 5.2.4 r.4 | r.4 |\n')
})

test('the tools work with clicks alone, and undo takes them back', async ({ page, app }) => {
  const { save } = await open(page, app)
  await clickFret(page, '5')
  await tool(page, 'Eighth note').click()
  await tool(page, 'Dot').click()
  await tool(page, 'Vibrato').click()
  await expect(tool(page, 'Vibrato')).toHaveAttribute('aria-pressed', 'true')
  await expect(tool(page, 'Eighth note')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText('Bar 1 is 0.25 beats short')).toBeVisible()
  await tool(page, 'Add beat').click()
  await tool(page, 'Copy bar').click()
  await tool(page, 'Paste bar').click()
  await page.getByRole('button', { name: 'Undo' }).click()
  await page.getByRole('button', { name: 'Undo' }).click()
  expect(await save()).toBe(simple.replace('5.1.4', '5.1{v}.8 {d}'))
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled()
  await page.getByRole('button', { name: 'Redo' }).click()
  await clickFret(page, '5')
  await expect(tool(page, 'Eighth note')).toHaveAttribute('aria-pressed', 'true')
})

test('bars can be added and deleted', async ({ page, app }) => {
  const { save } = await open(page, app)
  await tool(page, 'Add bar').click()
  await expect(place(page)).toHaveText('Bar 2, beat 1, string 1')
  expect(await save()).toContain('r.4 | r.1 | 3.3.1 |')
  await tool(page, 'Delete bar').click()
  expect(await save()).toBe(simple)
})

test('an action that cannot work says why and changes nothing', async ({ page, app }) => {
  await open(page, app)
  await clickFret(page, '7', 2)
  await tool(page, 'Vibrato').click()
  await expect(page.getByText('Choose a note first.')).toBeVisible()
  await expect(page.getByText('All changes saved')).toBeVisible()
})

test('song settings and tracks', async ({ page, app }) => {
  const { save } = await open(page, app)
  await page.getByRole('button', { name: 'Song settings' }).click()
  const dialog = page.getByRole('dialog', { name: 'Song settings' })
  await dialog.getByLabel('Title').fill('Better riff')
  await dialog.getByLabel('Tempo').fill('95')
  await dialog.getByRole('button', { name: 'Add bass' }).click()
  await dialog.getByRole('button', { name: 'Add drums' }).click()
  await dialog.getByRole('group', { name: 'Track 1' }).getByLabel('Tuning').selectOption('Drop D')
  await dialog.getByRole('group', { name: 'Track 1' }).getByLabel('Name').fill('Lead')
  await dialog.getByRole('group', { name: 'Track 2' }).getByRole('button', { name: 'Remove Bass' }).click()
  await dialog.getByRole('button', { name: 'Done' }).click()

  await page.getByRole('combobox', { name: 'Track shown' }).selectOption('Drums')
  await tool(page, 'Kick').click()
  await tool(page, 'Closed hi-hat').click()
  const text = await save()
  expect(text).toContain('\\title "Better riff" // mine')
  expect(text).toContain('\\tempo 95')
  expect(text).toContain('\\track "Lead"\n\\tuning (E4 B3 G3 D3 A2 D2)')
  expect(text).toContain('(KickHit HiHatClosed).1')
  expect(text).not.toContain('Bass')
})

test('playing starts at the selected beat, and Space and speed work', async ({ page, app }) => {
  await open(page, app)
  await clickFret(page, '3')
  const bar = page.getByRole('toolbar', { name: 'Playback' })
  await bar.getByRole('button', { name: /^Speed/ }).click()
  await page.getByRole('region', { name: 'Speed' }).getByRole('button', { name: '50%' }).click()
  await bar.getByRole('button', { name: 'Play' }).click()
  await expect(bar.getByRole('button', { name: 'Pause' })).toBeVisible()
  const cell = (await page.locator('.edit-cell').boundingBox())!
  await expect.poll(async () => Math.abs(((await page.locator('.note-band').boundingBox())?.x ?? 0) - cell.x)).toBeLessThan(12)
  await page.keyboard.press('Space')
  await expect(bar.getByRole('button', { name: 'Play' })).toBeVisible()
  await page.keyboard.press('l')
  await expect(bar.getByRole('button', { name: 'Stop looping Bar 2' })).toBeVisible()
})

test('both views stay in step, and mistakes pause clicking', async ({ page, app }) => {
  await open(page, app)
  await clickFret(page, '5')
  await page.getByRole('button', { name: 'Text' }).click()
  await page.keyboard.press('Escape')
  await tool(page, 'Dot').click()
  const text = page.getByRole('textbox', { name: 'Song text' })
  await expect(text).toContainText('5.1.4 {d}')
  await page.locator('.cm-line').nth(4).click()
  await page.keyboard.press('End')
  await page.keyboard.type(' 1.9.4 |')
  await expect(page.getByText('The text has a mistake. Fix it to edit by clicking.')).toBeVisible()
  await expect(tool(page, 'Dot')).toBeDisabled()
  for (let i = 0; i < 8; i++) await page.keyboard.press('Backspace')
  await expect(tool(page, 'Dot')).toBeEnabled()
})

test('phones get a number pad', async ({ page, app, isPhone }) => {
  test.skip(!isPhone, 'phone only')
  const { save } = await open(page, app)
  await clickFret(page, '8')
  const pad = page.getByRole('group', { name: 'Frets' })
  expect(await pad.getByRole('button').evaluateAll(keys => keys.filter(key => key.scrollWidth > key.clientWidth).map(key => key.textContent))).toEqual([])
  await pad.getByRole('button', { name: 'Fret 1', exact: true }).click()
  await pad.getByRole('button', { name: 'Fret 0', exact: true }).click()
  expect(await save()).toContain('7.1.4 10.1.4 r.4')
  await expect(page.locator('body')).toHaveJSProperty('scrollWidth', 390)
})

test('tools and play controls stay on screen with a long song', async ({ page, app }) => {
  await open(page, app, simple.replace('| 3.3.1 |', '| 3.3.1 |'.repeat(40)))
  await expect(page.getByRole('toolbar', { name: 'Editing' })).toBeInViewport({ ratio: 1 })
  await expect(page.getByRole('button', { name: 'Play' })).toBeInViewport({ ratio: 1 })
})
