import path from 'path'
import fs from 'fs/promises'
import Fastify from 'fastify'
import { fileURLToPath } from 'url'
import fastifyStatic from '@fastify/static'
import fastifyMiddie from '@fastify/middie'
import { createServer as createViteServer } from 'vite'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const rootDir = path.resolve(__dirname, '..')
const isProduction = process.env.NODE_ENV === 'production'
const port = Number(process.env.PORT) || 3000

async function createServer() {
  const app = Fastify({
    logger: true
  })

  let vite: any
  if (!isProduction) {
    // 开发模式：创建 Vite 服务器
    vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'custom'
    })
    
    // 注册 middie 以支持 Vite 中间件
    await app.register(fastifyMiddie)
    // @ts-ignore
    app.use(vite.middlewares)
  } else {
    // 生产模式：使用构建后的静态文件
    await app.register(fastifyStatic, {
      root: path.resolve(rootDir, './dist/client'),
      prefix: '/'
    })
  }

  // 处理所有路由
  app.get('*', async (request, reply) => {
    const url = request.url

    try {
      // 1. 读取 index.html
      let template: string
      if (!isProduction) {
        template = await fs.readFile(path.resolve(rootDir, 'index.html'), 'utf-8')
        template = await vite.transformIndexHtml(url, template)
      } else {
        template = await fs.readFile(
          path.resolve(rootDir, './dist/client/index.html'),
          'utf-8'
        )
      }

      // 2. 加载服务端入口
      let render: any
      if (!isProduction) {
        render = (await vite.ssrLoadModule('/pages/index.server.tsx')).render
      } else {
        render = (await import(path.resolve(rootDir, './dist/server/index.server.js'))).render
      }

      // 3. 渲染应用 HTML
      const appHtml = await render(url)

      // 4. 注入应用渲染的 HTML 到模板中
      const html = template.replace(`<!--app-html-->`, appHtml)

      reply.type('text/html').code(200).send(html)
    } catch (e: any) {
      if (!isProduction) {
        vite.ssrFixStacktrace(e)
      }
      console.error(e.stack)
      reply.code(500).send(e.stack)
    }
  })

  await app.listen({ port, host: '0.0.0.0' })
  console.log(`Server started at http://localhost:${port}`)
}

createServer().catch((err) => {
  console.error('Failed to start server:', err)
  process.exit(1)
})
