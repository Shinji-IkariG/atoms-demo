import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'

export default defineConfig({
  root: 'web',
  plugins: [react()],
  server: {
    fs: {
      allow: ['web', 'shared', 'node_modules'].map(dir => resolve(dir)),
      deny: ['.env', '.env.*', '*.{crt,pem,key}', '**/.git/**', '**/.local/**', '**/*.sqlite*'],
    },
  },
  build: { outDir: '../dist', emptyOutDir: true },
})
