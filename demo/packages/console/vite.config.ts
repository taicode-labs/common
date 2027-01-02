import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import tsconfigPaths from 'vite-tsconfig-paths'
import { defineConfig, loadEnv } from 'vite'

export default defineConfig(({ command }) => {
  const env = loadEnv(command, process.cwd(), '')
  const port = Number(env.WEB_PORT) || 8428
  const apiTarget = env.VITE_DEV_API_TARGET || 'http://127.0.0.1:3100'

  return {
    build: {
      outDir: 'output',
      emptyOutDir: true,
    },
    server: {
      port,
      host: true,
      proxy: {
        '/api': {
          changeOrigin: true,
          target: apiTarget,
          rewrite: (path) => path.replace(/^\/api/, ''),
        },
      },
    },
    preview: {
      port,
      host: true,
    },
    plugins: [
      react(),
      tailwindcss(),
      tsconfigPaths(),
    ],
  }
})
