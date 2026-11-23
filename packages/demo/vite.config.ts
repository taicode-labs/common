import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

import type { Connect, Plugin } from 'vite'
import type { IncomingMessage, ServerResponse } from 'node:http'

interface MockTodo {
  readonly id: string
  readonly title: string
  readonly done: boolean
}

const seed: readonly MockTodo[] = [
  { id: 'seed-1', title: 'client 层从 env 读到接口地址', done: true },
  { id: 'seed-2', title: 'service 层持有业务状态并在 init 时加载', done: false },
  { id: 'seed-3', title: 'page 模块闭包传 service 给组件', done: false },
]

/** demo 用的内存接口：只支持 GET 列表与 POST 整表覆盖 */
function mockApi(): Plugin {
  let todos: readonly MockTodo[] = seed

  const handle = (request: IncomingMessage, response: ServerResponse, next: Connect.NextFunction): void => {
    const path = (request.url ?? '').split('?')[0]
    if (path !== '/api/todos') {
      next()
      return
    }

    response.setHeader('content-type', 'application/json; charset=utf-8')
    if (request.method === 'GET') {
      response.end(JSON.stringify(todos))
      return
    }

    if (request.method === 'POST') {
      let body = ''
      request.on('data', (chunk: Buffer) => { body += chunk.toString() })
      request.on('end', () => {
        try {
          const parsed: unknown = JSON.parse(body)
          if (!Array.isArray(parsed)) {
            response.statusCode = 400
            response.end()
            return
          }
          todos = parsed as readonly MockTodo[]
          response.end(JSON.stringify(todos))
        } catch {
          response.statusCode = 400
          response.end()
        }
      })
      return
    }

    response.statusCode = 405
    response.end()
  }

  return {
    name: 'demo-mock-api',
    configureServer(server) { server.middlewares.use(handle) },
    configurePreviewServer(server) { server.middlewares.use(handle) },
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), mockApi()],
  build: {
    outDir: 'output',
    emptyOutDir: true,
  },
})
