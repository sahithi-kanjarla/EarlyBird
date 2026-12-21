import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// base './' so the build works under any GitHub Pages sub-path or on Vercel.
export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
})
