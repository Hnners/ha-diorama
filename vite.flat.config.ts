import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'
import { fileURLToPath } from 'node:url'

// The pre-drawn room card, built on its own: the labels and the drawing, no
// three. Preact stands in for React and the icons are drawn from their paths,
// which keeps it to a small part of React's size. See src/flat/main.tsx.
const src = (path: string) => fileURLToPath(new URL(`./src/${path}`, import.meta.url))
export default defineConfig({
  plugins: [tailwindcss(), react({ jsxImportSource: 'preact' })],
  define: { 'process.env.NODE_ENV': '"production"' },
  resolve: {
    alias: [
      { find: /^#\//, replacement: `${src('')}` },
      { find: /^react-dom\/client$/, replacement: 'preact/compat/client' },
      { find: /^react-dom$/, replacement: 'preact/compat' },
      { find: /^react\/jsx-runtime$/, replacement: 'preact/jsx-runtime' },
      { find: /^react$/, replacement: 'preact/compat' },
      { find: /^@fortawesome\/react-fontawesome$/, replacement: src('flat/icon.tsx') },
    ],
  },
  build: {
    lib: { entry: 'src/flat/main.tsx', formats: ['es'], fileName: () => 'sims-card-flat.js' },
    rollupOptions: { output: { inlineDynamicImports: true } },
    minify: true,
    copyPublicDir: false,
    outDir: 'dist/flat',
    emptyOutDir: true,
  },
})
