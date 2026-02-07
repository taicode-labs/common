import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'path'

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    minify: false,
    sourcemap: true
  },
  resolve: {
    alias: {
      // shadcn 路径别名
      '@': path.resolve(__dirname, './'),
      '@/lib': path.resolve(__dirname, './lib'),
      '@/components': path.resolve(__dirname, './components'),
      // 将 packages 依赖指向源码目录,而不是构建产物
      '@taicode/common-web': path.resolve(__dirname, '../packages/web/source'),
      '@taicode/common-base': path.resolve(__dirname, '../packages/base/source'),
      '@taicode/common-server': path.resolve(__dirname, '../packages/server/source'),
    }
  },
  optimizeDeps: {
    // 排除本地 packages,避免预构建
    exclude: [
      '@taicode/common-base',
      '@taicode/common-web',
      '@taicode/common-server'
    ]
  },
  server: {
    watch: {
      // 监听 packages 目录的变化
      ignored: ['!**/node_modules/**', '!**/packages/**/source/**']
    }
  }
})
