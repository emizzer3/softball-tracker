import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'offline-shell',
      apply: 'build',
      writeBundle({ dir }, bundle) {
        const assets = [...Object.keys(bundle).filter(file => file.startsWith('assets/')), 'manifest.json', 'icon-192.png', 'icon-512.png'].sort()
        const worker = readFileSync('public/sw.js', 'utf8')
        const version = createHash('sha256').update(worker).update(JSON.stringify(assets))
          .update(readFileSync(join(dir, 'index.html'))).digest('hex').slice(0, 16)
        writeFileSync(join(dir, 'sw.js'), worker
          .replace('softball-shell-dev', 'softball-shell-' + version)
          .replace('const ASSETS = []', 'const ASSETS = ' + JSON.stringify(assets)))
      },
    },
  ],
  base: '/softball-tracker/',
  build: {
    outDir: 'dist',
  },
  test: {
    include: ['src/**/*.test.{js,jsx}'],
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/tests/setup.js'],
  },
})
