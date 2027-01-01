import type { Page } from '@playwright/test'
import { expect, test, type TestApp } from './helpers.ts'

async function open(page: Page, app: TestApp, text: string) {
  await app.add('a.atex', text)
  const [{ id }] = await app.call('GET', '/api/songs')
  await page.goto(`${app.url}/songs/${id}`)
  await expect(page.getByRole('button', { name: 'Play' })).toBeEnabled({ timeout: 10_000 })
}

test('the screen stays on only while music plays', async ({ page, app }) => {
  await page.addInitScript(() => {
    const locks = { held: 0 }
    Object.assign(window, { locks })
    Object.defineProperty(navigator, 'wakeLock', {
      value: { request: async () => (locks.held++, { release: async () => void locks.held-- }) },
    })
  })
  const held = () => page.evaluate(() => (window as unknown as { locks: { held: number } }).locks.held)
  await open(page, app, `\\title "A"\n${'3.3.4 0.2.4 1.2.4 3.2.4 | '.repeat(30)}`)
  expect(await held()).toBe(0)
  await page.getByRole('button', { name: 'Play' }).click()
  await expect.poll(held).toBe(1)
  await page.getByRole('button', { name: 'Pause' }).click()
  await expect.poll(held).toBe(0)
})

test('the app can be installed', async ({ page, app }) => {
  await page.goto(app.url)
  const client = await page.context().newCDPSession(page)
  const { errors, data, url } = await client.send('Page.getAppManifest')
  expect(url).toBe(`${app.url}/manifest.webmanifest`)
  expect(errors).toEqual([])
  const { icons } = JSON.parse(data!) as { icons: { src: string; type: string }[] }
  for (const { src, type } of [...icons, { src: '/icon-180.png', type: 'image/png' }]) {
    const response = await page.request.get(app.url + src)
    expect(response.status()).toBe(200)
    expect(response.headers()['content-type']).toContain(type)
  }
})

test('a left-handed neck is mirrored at once, in songs and jams', async ({ page, app }) => {
  await open(page, app, '\\title "A"\n3.5.1 |')
  await page.getByRole('button', { name: 'Neck', exact: true }).click()
  const nut = page.locator('.neck .nut')
  const mark = page.locator('.neck [data-fret="3"]')
  const nutIsLeft = async () => (await nut.boundingBox())!.x < (await mark.first().boundingBox())!.x
  await expect(mark).toHaveCount(1)
  expect(await nutIsLeft()).toBe(true)
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('checkbox', { name: 'Left-handed' }).check()
  await page.getByRole('button', { name: 'Done' }).click()
  expect(await nutIsLeft()).toBe(false)

  await page.goto(`${app.url}/jam/new`)
  await page.getByRole('button', { name: 'Jam', exact: true }).click()
  await page.getByRole('button', { name: 'View', exact: true }).click()
  await page.getByRole('button', { name: 'Whole', exact: true }).click()
  await expect(nut).toBeInViewport()
  expect(await nutIsLeft()).toBe(false)
})
