import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Built into ../web/chat so Vercel serves it at /chat/ next to the main app.
export default defineConfig({
  base: '/chat/',
  plugins: [react()],
  build: { outDir: '../web/chat', emptyOutDir: true, chunkSizeWarningLimit: 4000 },
  server: { fs: { allow: ['..'] } },
})
