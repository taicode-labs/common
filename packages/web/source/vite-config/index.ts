import type { PluginOption, ServerOptions, BuildOptions } from 'vite'
import svgr from 'vite-plugin-svgr'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import tsconfigPaths from 'vite-tsconfig-paths'
import i18nextLoader from 'vite-plugin-i18next-loader'
import { i18nextChecker } from 'vite-plugin-i18next-checker'
import { VitePWA } from 'vite-plugin-pwa'
import { visualizer } from 'rollup-plugin-visualizer'

export interface CommonViteConfigOptions {
  /** 开发服务器端口 */
  port?: number
  /** API 基础 URL */
  apiBaseUrl?: string
  /** 是否开发模式 */
  isDev: boolean
  /** 是否构建模式 */
  isBuild: boolean
  /** 项目特定的代理配置 */
  proxy?: ServerOptions['proxy']
  /** manualChunks 配置 */
  manualChunks?: BuildOptions['rollupOptions'] extends { output?: { manualChunks?: infer M } } ? M : undefined
  /** PWA 配置覆盖 */
  pwaOptions?: Parameters<typeof VitePWA>[0]
  /** 预热文件 */
  warmupFiles?: string[]
  /** 额外的插件 */
  extraPlugins?: PluginOption[]
  /** 优化依赖 include */
  optimizeDepsInclude?: string[]
}

/**
 * 创建通用的 Vite 构建配置
 * 减少各个项目的配置重复
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function createCommonViteConfig(options: CommonViteConfigOptions): any {
  const {
    port = 5173,
    apiBaseUrl = 'http://localhost:8428',
    isDev,
    isBuild,
    proxy = {},
    manualChunks,
    pwaOptions = {},
    warmupFiles = ['./source/main.tsx', './source/routes.tsx'],
    extraPlugins = [],
    optimizeDepsInclude = [
      'react',
      'react-dom',
      '@tanstack/react-router',
      'mobx',
      'mobx-react-lite',
      'date-fns',
      'zod',
      'clsx',
      'tailwind-merge',
    ]
  } = options

  // 默认的 sign-in/sign-out 代理配置
  const defaultProxy: ServerOptions['proxy'] = {
    '/sign-in': {
      target: 'https://account.taicode.app',
      changeOrigin: true,
      followRedirects: true,
      configure: (proxy) => {
        proxy.on('proxyReq', (proxyReq, req, res) => {
          const fullPath = req.url || '/sign-in'
          res.writeHead(302, { Location: `https://account.taicode.app${fullPath}` })
          res.end()
        })
      }
    },
    '/sign-out': {
      target: 'https://account.taicode.app',
      changeOrigin: true,
      followRedirects: true,
      configure: (proxy) => {
        proxy.on('proxyReq', (proxyReq, req, res) => {
          const fullPath = req.url || '/sign-out'
          res.writeHead(302, { Location: `https://account.taicode.app${fullPath}` })
          res.end()
        })
      }
    }
  }

  return {
    cacheDir: '.vite',

    build: {
      outDir: 'output',
      rollupOptions: {
        output: {
          manualChunks: manualChunks || ((id: string) => {
            if (id.includes('node_modules/')) {
              return 'vendor'
            }
          })
        }
      },
      chunkSizeWarningLimit: 1500,
      sourcemap: isDev,
      minify: isBuild ? 'esbuild' : false,
      target: 'es2022',
      reportCompressedSize: true,
      cssCodeSplit: true,
      commonjsOptions: {
        strictRequires: true,
      }
    },

    preview: { port, host: true },

    server: {
      port,
      host: true,
      watch: {
        ignored: ['**/node_modules/**', '**/.git/**', '**/output/**'],
      },
      warmup: {
        clientFiles: warmupFiles,
      },
      proxy: {
        ...defaultProxy,
        ...proxy
      }
    },

    plugins: [
      svgr(),
      react({
        babel: {
          plugins: [
            ['@babel/plugin-proposal-decorators', { version: '2023-11' }]
          ]
        },
      }),
      tailwindcss(),
      tsconfigPaths(),
      i18nextLoader({
        paths: ['public/locale'],
        namespaceResolution: 'basename'
      }),
      ...(isDev ? [i18nextChecker({
        srcDir: 'source',
        localeDir: 'public/locale',
        languages: ['zh-CN', 'en-US'],
        namespaces: ['console'],
        failOnError: false,
        checkUnused: true,
        removeUnused: false
      })] : []),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['favicon.ico', 'apple-touch-icon.png', 'masked-icon.svg'],
        manifest: false,
        workbox: {
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          globIgnores: ['**/stats.html'],
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/fonts\.(googleapis|gstatic)\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts',
                cacheableResponse: {
                  statuses: [0, 200]
                }
              }
            },
            {
              urlPattern: /^https:\/\/api\..*/i,
              handler: 'NetworkFirst',
              options: {
                cacheName: 'api-cache',
                cacheableResponse: {
                  statuses: [0, 200]
                }
              }
            }
          ],
          ...pwaOptions.workbox
        },
        devOptions: {
          enabled: true
        },
        ...pwaOptions
      }),
      ...(isBuild ? [visualizer({
        filename: 'output/stats.html',
        open: false,
        gzipSize: true,
        brotliSize: true,
        template: 'treemap'
      })] : []),
      ...extraPlugins
    ],

    optimizeDeps: {
      include: optimizeDepsInclude,
      exclude: [],
    }
  }
}

/**
 * 创建简单的 API 代理配置
 */
export function createApiProxy(path: string, target: string, rewritePath?: string) {
  return {
    [path]: {
      changeOrigin: true,
      cookieDomainRewrite: '',
      target,
      rewrite: rewritePath ? ((pathStr: string) => pathStr.replace(new RegExp(`^${path}`), rewritePath)) : undefined
    }
  }
}
