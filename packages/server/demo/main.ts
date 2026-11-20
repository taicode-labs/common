/**
 * 简单 demo：启动服务 → 打一圈请求 → 手动重跑配置 → 出 OpenAPI → 关闭。
 *
 * 在 `packages/server` 下执行（Node 24 原生擦除类型，不需要 tsx）：
 *
 * ```bash
 * pnpm run build && node demo/main.ts
 * ```
 *
 * 想自己用 curl 玩：把 `API_PORT` 改成 `'3000'`，并去掉末尾的自检序列与 `close()`。
 */
// env 必须在 import 框架之前落位：env 模块在首次加载时快照外部注入值
process.env.ENV ??= 'development'
// 默认静音：demo 的输出以响应信封为主；想看框架日志就 `LOG_LEVEL=info node demo/main.ts`
process.env.LOG_LEVEL ??= 'silent'
process.env.APP_GREETING ??= '你好'
process.env.PROFILE_SERVICE_URL ??= 'mem://profile'
// 0 = 让内核分配空闲端口：demo 自检完就退出，不占用固定端口
process.env.API_PORT = '0'

const { generateOpenApi, refreshConfig, startServer } = await import('../output/index.js')
const { server } = await import('./app.ts')
const { DEMO_DURATION_HEADER } = await import('./plugins/request-timing.ts')

interface Envelope {
  status: string
  message: string
  data: unknown
}

const app = await startServer(server)
const address = app.server.address()
const port = typeof address === 'object' && address !== null ? address.port : 0
const base = `http://127.0.0.1:${port}`

async function call(method: string, path: string, payload?: unknown): Promise<Envelope> {
  const response = await fetch(`${base}${path}`, {
    method,
    // 内置 auth 生效后，受保护路由需要凭证；demo 的实现接受任意 token（见 units/auth-service.ts）
    headers: {
      authorization: 'Bearer demo-token',
      ...(payload === undefined ? {} : { 'content-type': 'application/json' }),
    },
    body: payload === undefined ? undefined : JSON.stringify(payload),
  })
  const envelope = (await response.json()) as Envelope
  // 这个 header 来自 plugins（`onSend` 钩子），不是路由自己写的
  const duration = response.headers.get(DEMO_DURATION_HEADER)
  console.log(`\n${method} ${path} → ${response.status}${duration === null ? '' : `（${duration}ms）`}`)
  console.log(JSON.stringify(envelope, null, 2))
  return envelope
}

console.log(`\n[demo] listening on ${base}`)
console.log(`[demo] plugin decorated app.demoStartedAt = ${new Date(app.demoStartedAt).toISOString()}`)

console.log('\n── 基础 ───────────────────────────────')
await call('GET', '/health')
await call('GET', '/demo/health')
await call('GET', '/settings')

console.log('\n── 业务：待办 ─────────────────────────')
await call('POST', '/todos', { title: '把 demo 跑通' })
const createdEnvelope = await call('POST', '/todos', { title: '完成并删掉这一条' })
const createdTodo = createdEnvelope.data as { id: string }
await call('GET', '/todos')
await call('GET', '/todos?limit=1')
await call('POST', `/todos/${createdTodo.id}/complete`)
await call('DELETE', `/todos/${createdTodo.id}`)

console.log('\n── 错误契约（模块自己翻译，响应层只做映射）──')
await call('POST', '/todos', { title: '' })
await call('DELETE', '/todos/not-exist')
await call('GET', '/hello/boom')
await call('POST', '/todos', { title: 42 })
await call('GET', '/hello/Ada')

console.log('\n── 配置热更新 ─────────────────────────')
const before = await call('GET', '/settings')
await refreshConfig(app)
const after = await call('GET', '/settings')
const revisionOf = (envelope: Envelope): number => (envelope.data as { revision: number }).revision
console.log(`\nrevision: ${revisionOf(before)} → ${revisionOf(after)}（refreshConfig 后立即生效）`)

console.log('\n── OpenAPI（不构造任何单元）────────────')
const document = await generateOpenApi(server)
const paths = (document.paths ?? {}) as Record<string, Record<string, unknown>>
for (const [path, operations] of Object.entries(paths)) {
  for (const method of Object.keys(operations)) {
    console.log(`  ${method.toUpperCase().padEnd(6)} ${path}`)
  }
}

await app.close()
console.log('\n[demo] closed')
