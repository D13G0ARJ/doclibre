import { readFileSync } from 'node:fs'
import react from '@vitejs/plugin-react'
import { type Plugin } from 'vite'
import { defineConfig } from 'vitest/config'

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'))

/**
 * Política de seguridad de la app publicada: solo puede cargar lo que va dentro
 * del propio APK. La única dirección externa permitida es la de GitHub, que se
 * usa cuando se toca "Buscar actualización". Así, "sin internet" no es una
 * promesa sino algo que el propio WebView hace cumplir.
 * (En desarrollo no se aplica: Vite necesita scripts en línea y WebSocket.)
 */
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob:",
  "worker-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "media-src 'self' data: blob:",
  "connect-src 'self' data: blob: https://api.github.com",
  "frame-src 'self' blob: data:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
].join('; ')

const politicaDeSeguridad = (): Plugin => ({
  name: 'doclibre-csp',
  apply: 'build',
  transformIndexHtml: (html) =>
    html.replace('<meta charset="UTF-8" />', `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`),
})

export default defineConfig({
  plugins: [react(), politicaDeSeguridad()],
  // Rutas relativas: la app se sirve desde el WebView de Android.
  base: './',
  define: {
    __VERSION__: JSON.stringify(version),
    __VUE_OPTIONS_API__: 'true',
    __VUE_PROD_DEVTOOLS__: 'false',
    __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false',
  },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 20000,
  },
  worker: {
    format: 'es',
  },
  test: {
    environment: 'node',
    include: ['pruebas/**/*.test.ts'],
  },
})
