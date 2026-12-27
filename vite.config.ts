import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

// O GitHub Pages não deixa configurar cabeçalhos, então a política de segurança vai na página.
const politica = (banco: string) => `default-src 'none'; connect-src 'self' ${banco}; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; manifest-src 'self'; worker-src 'self' blob:; base-uri 'none'; form-action 'self'`

export default defineConfig(({ mode }) => ({
  base: './', // funciona em qualquer subcaminho
  plugins: [react(), {
    name: 'politica', apply: 'build',
    transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: politica(loadEnv(mode, process.cwd()).VITE_GASTOS_URL) }, injectTo: 'head-prepend' }],
  }],
}))
