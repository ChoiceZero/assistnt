import { defineConfig } from 'vite'

/** The whole backend in one file, so the container needs no node_modules. */
export default defineConfig({
  publicDir: false,
  build: { ssr: 'core/main.ts', outDir: 'infra', emptyOutDir: false, target: 'node24', license: { fileName: 'licencias.md' }, rollupOptions: { output: { entryFileNames: 'core.mjs', codeSplitting: false } } },
  ssr: { noExternal: true },
})
