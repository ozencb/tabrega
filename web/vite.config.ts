import { alphaTab } from '@coderline/alphatab-vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { defineConfig, type Plugin } from 'vite'

/** Loads our loop timing fix into alphaTab's synthesis worker. alphaTab's own files stay as they are. */
function seamlessLoop(): Plugin {
  const fix = fileURLToPath(new URL('./src/player/seamless-loop.ts', import.meta.url))
  const applied = new Set<string>()
  return {
    name: 'tabrega:seamless-loop',
    enforce: 'pre',
    transform(code, id) {
      // The worker hands its synthesizer to nobody, so the core passes it on.
      if (/alphaTab\.core(\.min)?\.mjs/.test(id)) {
        const install = 'SynthWorkerHost.install(Environment.globalThis, new VorbisDecoder());'
        if (!code.includes(install)) return
        applied.add('core')
        return { code: code.replace(install, `globalThis.tabregaSynth?.(${install.slice(0, -1)});`), map: null }
      }
      if (!/alphaTab\.worker(\.min)?\.mjs/.test(id)) return
      const start = 'alphaTab.Environment.initializeWorker()'
      if (!code.includes(start)) return
      applied.add('worker')
      return { code: `import { installSeamlessLoop } from ${JSON.stringify(fix)}\n${code.replace(start, `globalThis.tabregaSynth = installSeamlessLoop; ${start}`)}`, map: null }
    },
    buildEnd(error) {
      if (!error && applied.size < 2 && this.environment.mode === 'build') this.error("alphaTab's worker was not found, so loops would not keep time.")
    },
  }
}

export default defineConfig({
  root: import.meta.dirname,
  plugins: [react(), seamlessLoop(), alphaTab()],
  // alphaTab is one large file, loaded only with the player.
  build: { chunkSizeWarningLimit: 1350, license: { fileName: 'licenses.md' } },
  server: { proxy: { '/api': 'http://localhost:3000' } },
})
