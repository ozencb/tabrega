import type { Page } from '@playwright/test'
import { expect, openSidebar, songs, test, tex } from './helpers.ts'

const titles = (page: Page) => songs(page).locator('.song-title').allTextContents()

test('setlists can be made, filled, reordered, renamed and deleted', async ({ page, app, isPhone }) => {
  for (const title of ['A one', 'B two', 'C three']) await app.add(`${title}.atex`, tex(title))
  await page.goto(app.url)

  await page.getByRole('button', { name: 'Options for A one' }).click()
  await page.getByRole('menuitem', { name: 'Add to setlist' }).click()
  await page.getByRole('dialog').getByLabel('New setlist').fill('Gig')
  await page.getByRole('dialog').getByRole('button', { name: 'Create and add' }).click()
  await expect(page.getByRole('status')).toContainText('Added A one to Gig')
  for (const title of ['B two', 'C three']) {
    await page.getByRole('button', { name: `Options for ${title}` }).click()
    await page.getByRole('menuitem', { name: 'Add to setlist' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Gig' }).click()
    await expect(page.getByRole('status')).toContainText(`Added ${title} to Gig`)
  }

  await openSidebar(page, isPhone)
  await page.getByRole('link', { name: /^Gig/ }).click()
  await expect.poll(() => titles(page)).toEqual(['A one', 'B two', 'C three'])

  await page.getByRole('button', { name: 'Move A one' }).focus()
  await page.keyboard.press('ArrowDown')
  await expect.poll(() => titles(page)).toEqual(['B two', 'A one', 'C three'])
  await expect(page.getByRole('button', { name: 'Move A one' })).toBeFocused()

  if (isPhone) await expect(page.getByRole('navigation', { name: 'Library' })).toBeHidden()
  const from = (await page.getByRole('button', { name: 'Move C three' }).boundingBox())!
  const to = (await page.getByRole('button', { name: 'Move B two' }).boundingBox())!
  await page.mouse.move(from.x + 10, from.y + 20)
  await page.mouse.down()
  await page.mouse.move(to.x + 10, to.y + 18, { steps: 6 })
  await page.mouse.up()
  await expect.poll(() => titles(page)).toEqual(['C three', 'B two', 'A one'])
  await page.reload()
  await expect.poll(() => titles(page)).toEqual(['C three', 'B two', 'A one'])

  await page.getByRole('button', { name: 'Options for B two' }).click()
  await page.getByRole('menuitem', { name: 'Remove from setlist' }).click()
  await expect.poll(() => titles(page)).toEqual(['C three', 'A one'])

  await openSidebar(page, isPhone)
  await page.getByRole('button', { name: 'Options for Gig' }).click()
  await page.getByRole('menuitem', { name: 'Rename' }).click()
  await page.getByRole('dialog').getByLabel('Name').fill('Band set')
  await page.getByRole('dialog').getByRole('button', { name: 'Rename' }).click()
  await page.getByRole('button', { name: 'Options for Band set' }).click()
  await page.getByRole('menuitem', { name: 'Delete' }).click()
  await expect(page.getByRole('dialog')).toContainText('The songs stay in your library')
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click()
  await expect(songs(page)).toHaveCount(3)
})

test('an empty setlist can be created from the sidebar', async ({ page, app, isPhone }) => {
  await page.goto(app.url)
  await openSidebar(page, isPhone)
  await page.getByRole('button', { name: 'New setlist' }).click()
  await page.getByRole('dialog').getByLabel('Name').fill('This week')
  await page.getByRole('dialog').getByRole('button', { name: 'Create' }).click()
  await expect(page.getByText('This setlist is empty')).toBeVisible()
})
