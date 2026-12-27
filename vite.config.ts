import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  root: 'src',
  publicDir: '../resources/public',
  build: { outDir: '../out/web', emptyOutDir: true, target: 'chrome140', license: { fileName: 'licencias.md' } },
  worker: { format: 'es' },
  server: { port: 5173, strictPort: true },
  plugins: [react()],
})
