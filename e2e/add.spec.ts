import { gp } from '../server/test/archives.ts'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, odeToJoy, odeToJoyXml, openSidebar, songs, test, tex } from './helpers.ts'

const file = (name: string, content: string | Uint8Array) => ({ name, mimeType: 'text/plain', buffer: Buffer.from(content) })
const choose = async (page: import('@playwright/test').Page, item: string) => {
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByRole('menuitem', { name: item }).click()
}

test('uploads files and names the ones it refused', async ({ page, app }) => {
  await page.goto(app.url)
  const chooser = page.waitForEvent('filechooser')
  await choose(page, 'Upload files')
  await (await chooser).setFiles([file('a.atex', tex('Greensleeves')), file('b.musicxml', odeToJoyXml), file('song.gp', 'x'), file('notes.pdf', 'x')])
  const dialog = page.getByRole('dialog', { name: 'Some files were not added' })
  await expect(dialog).toContainText('song.gp')
  await expect(dialog).toContainText('This file could not be read.')
  await expect(dialog).toContainText('notes.pdf')
  await expect(dialog).toContainText('This file type is not supported.')
  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect(songs(page)).toHaveCount(2)
})

async function upload(page: import('@playwright/test').Page, ...files: ReturnType<typeof file>[]) {
  const chooser = page.waitForEvent('filechooser')
  await choose(page, 'Upload files')
  await (await chooser).setFiles(files)
}

test('a Guitar Pro file is converted and can be edited', async ({ page, app }) => {
  await page.goto(app.url)
  await upload(page, file('ode.gp', gp(odeToJoy)))
  await expect(page.getByRole('status')).toContainText('Added Ode to Joy. Converted to alphaTex. Keep your original file.')
  await songs(page).first().getByRole('link', { name: 'Ode to Joy' }).click()
  await page.getByRole('link', { name: 'Edit' }).click()
  await expect(page).toHaveURL(/\/edit/)
  await expect(page.locator('.at-surface').first()).toBeVisible()
})

test('says what a converted file lost', async ({ page, app }) => {
  await app.add('a.atex', tex('Lossy'))
  await page.goto(app.url)
  const [song] = await app.call('GET', '/api/songs')
  await page.route('**/api/songs', route =>
    route.request().method() === 'POST'
      ? route.fulfill({ json: { results: [{ name: 'lossy.gp', song, converted: { lost: ['bends', 'slides'] } }] } })
      : route.continue(),
  )
  await upload(page, file('lossy.gp', 'x'))
  const dialog = page.getByRole('dialog', { name: 'Some details were lost' })
  await expect(dialog).toContainText('lossy.gp')
  await expect(dialog).toContainText('Added without: bends, slides.')
})

test('files can be dropped on the page', async ({ page, app }) => {
  await page.goto(app.url)
  const data = await page.evaluateHandle(content => {
    const transfer = new DataTransfer()
    transfer.items.add(new File([content], 'dropped.atex'))
    return transfer
  }, tex('Dropped'))
  await page.dispatchEvent('main', 'dragover', { dataTransfer: data })
  await page.dispatchEvent('main', 'drop', { dataTransfer: data })
  await expect(songs(page)).toHaveCount(1)
  await expect(page.getByRole('status')).toContainText('Added Dropped')
})

test('links a collection, saves a song from it, and removes it', async ({ page, app, site, isPhone }) => {
  const url = site.setCollection("Bob's tabs", [{ path: 'x.atex', title: 'Scarborough Fair' }, { path: 'y.atex', title: 'Greensleeves' }], [{ path: '../bad.atex', title: 'Bad' }])
  await page.goto(app.url)
  await choose(page, 'Link a collection or file')
  const dialog = page.getByRole('dialog', { name: 'Link a collection or file' })
  await dialog.getByLabel('Link').fill(`${site.url}/wrong.json`)
  await dialog.getByRole('button', { name: 'Add link' }).click()
  await expect(dialog.getByRole('alert')).toContainText('There is no collection at this address')
  await expect(dialog.getByLabel('Link')).toHaveValue(`${site.url}/wrong.json`)
  await dialog.getByLabel('Link').fill(url)
  await dialog.getByRole('button', { name: 'Add link' }).click()
  await expect(page.getByRole('status')).toContainText("Linked Bob's tabs with 2 songs. 1 entry was skipped")
  await expect(songs(page)).toHaveCount(2)

  await page.goto(app.url)
  await page.getByRole('button', { name: 'Save Greensleeves to my library' }).click()
  await expect(songs(page).filter({ hasText: 'Greensleeves' })).not.toContainText("Bob's tabs")
  await expect(songs(page)).toHaveCount(2)

  await openSidebar(page, isPhone)
  await page.getByRole('button', { name: "Options for Bob's tabs" }).click()
  await page.getByRole('menuitem', { name: 'Remove' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Remove' }).click()
  await expect(songs(page)).toHaveCount(1)
})

test('deleting a song asks first and says the file goes too', async ({ page, app }) => {
  await app.add('a.atex', tex('Keep'))
  await app.add('b.atex', tex('Drop'))
  await page.goto(app.url)
  const start = async () => {
    await page.getByRole('button', { name: 'Options for Drop' }).click()
    await page.getByRole('menuitem', { name: 'Delete' }).click()
  }
  await start()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('b.atex')
  await expect(dialog).toContainText('removed from the library folder')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(songs(page)).toHaveCount(2)
  await start()
  await dialog.getByRole('button', { name: 'Delete' }).click()
  await expect(songs(page)).toHaveCount(1)
})

test('rescan picks up files dropped in the folder', async ({ page, app, isPhone }) => {
  await app.add('a.atex', tex('A'))
  await page.goto(app.url)
  writeFileSync(join(app.library, 'b.atex'), tex('B'))
  await openSidebar(page, isPhone)
  await page.getByRole('button', { name: 'Options for My library' }).click()
  await page.getByRole('menuitem', { name: 'Rescan' }).click()
  await expect(page.getByRole('status')).toContainText('1 added')
  await expect(songs(page)).toHaveCount(2)
})

test('creates a new song', async ({ page, app }) => {
  await page.goto(app.url)
  await choose(page, 'New blank song')
  const dialog = page.getByRole('dialog', { name: 'New blank song' })
  await dialog.getByLabel('Title').fill('My riff')
  await dialog.getByRole('button', { name: 'Create song' }).click()
  await expect(page).toHaveURL(/\/songs\/\d+/)
  await page.goto(app.url)
  await expect(songs(page).first()).toContainText('My riff')
})
