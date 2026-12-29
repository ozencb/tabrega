import { alphaTab } from '@coderline/alphatab-vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { defineConfig, type Plugin } from 'vite'

/** Loads our loop timing fix into alphaTab's audio worker, before alphaTab starts there. alphaTab's own files stay as they are. */
function seamlessLoop(): Plugin {
  const fix = fileURLToPath(new URL('./src/player/seamless-loop.ts', import.meta.url))
  let applied = false
  return {
    name: 'tabrega:seamless-loop',
    enforce: 'pre',
    transform(code, id) {
      if (!/alphaTab\.worker(\.min)?\.mjs/.test(id)) return
      const start = 'alphaTab.Environment.initializeWorker()'
      applied = code.includes(start)
      const install = `installSeamlessLoop(alphaTab.synth.AlphaSynthBase); ${start}`
      return { code: `import { installSeamlessLoop } from ${JSON.stringify(fix)}\n${code.replace(start, install)}`, map: null }
    },
    buildEnd(error) {
      if (!error && !applied && this.environment.mode === 'build') this.error("alphaTab's worker was not found, so loops would not keep time.")
    },
  }
}

export default defineConfig({
  root: import.meta.dirname,
  plugins: [react(), seamlessLoop(), alphaTab()],
  // alphaTab is one large file, loaded only with the player.
  build: { chunkSizeWarningLimit: 1300, license: { fileName: 'licenses.md' } },
  server: { proxy: { '/api': 'http://localhost:3000' } },
})
