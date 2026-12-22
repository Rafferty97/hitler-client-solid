import { basename, resolve } from 'node:path'
import { defineConfig, mergeConfig } from 'vite'
import base from '../vite.config'
import { APP_PORT, WS_URL } from './support/env'

// Real environment variables take priority over .env files, and envDir points away from .env.local.
// Both matter: .env.local may name the production server and turn on autoplay.
process.env.VITE_WS_URL = WS_URL
delete process.env.VITE_AUTOPLAY

export default mergeConfig(
  base,
  defineConfig({
    envDir: __dirname,
    build: { outDir: resolve(__dirname, '.dist'), emptyOutDir: true },
    preview: { port: APP_PORT, strictPort: true },
    logLevel: 'warn',
    css: {
      modules: {
        // Predictable class names, e.g. "PlayerRail__Player", so tests can find elements that have no
        // role or text of their own without adding test ids to the app.
        generateScopedName: (name: string, file: string) =>
          `${basename(file.split('?')[0]).split('.')[0]}__${name}`,
      },
    },
  })
)
