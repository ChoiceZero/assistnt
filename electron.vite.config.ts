import react from '@vitejs/plugin-react'
import { defineConfig } from 'electron-vite'

export default defineConfig({
  main: { build: { license: { fileName: 'licencias.md' }, rollupOptions: { input: 'electron/main/index.ts' } } },
  preload: {
    build: {
      rollupOptions: {
        input: 'electron/preload/index.ts',
        // Sandboxed preloads must be CommonJS.
        output: { format: 'cjs', entryFileNames: 'index.cjs' },
      },
    },
  },
  renderer: {
    root: 'src',
    publicDir: '../resources/public',
    build: { license: { fileName: 'licencias.md' }, rollupOptions: { input: 'src/index.html' } },
    worker: { format: 'es' },
    plugins: [react()],
  },
})
