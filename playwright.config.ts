import { defineConfig } from '@playwright/test'

const launchOptions = { args: ['--autoplay-policy=no-user-gesture-required'] }

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  timeout: 20_000,
  expect: { timeout: 5_000 },
  reporter: [['line']],
  use: { launchOptions, trace: 'retain-on-failure' },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1280, height: 800 } } },
    { name: 'phone', use: { viewport: { width: 390, height: 760 }, isMobile: true, hasTouch: true } },
  ],
})
