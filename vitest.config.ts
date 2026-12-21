import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: { include: ['{shared,server,scripts,web}/test/**/*.test.ts'] },
})
