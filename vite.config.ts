import { defineConfig } from 'vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import viteReact from '@vitejs/plugin-react'
import { nitro } from 'nitro/vite'

export default defineConfig({
  resolve: { tsconfigPaths: true },
  server: { port: 3000 },
  ssr: { external: ['better-sqlite3', 'sharp'] },
  plugins: [
    nitro({ rollupConfig: { external: ['better-sqlite3', 'sharp'] } }),
    tanstackStart(),
    viteReact(),
  ],
})
