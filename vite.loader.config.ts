import { defineConfig } from 'vite'
import { fileURLToPath } from 'node:url'

// The room card's loader, built on its own: no React, no three, nothing but
// what shows a picture and fetches the full card. See src/loader.ts.
export default defineConfig({
  resolve: { alias: { '#': fileURLToPath(new URL('./src', import.meta.url)) } },
  build: {
    lib: { entry: 'src/loader.ts', formats: ['es'], fileName: () => 'sims-card.js' },
    minify: true,
    copyPublicDir: false,
    outDir: 'dist/loader',
    emptyOutDir: true,
  },
})
