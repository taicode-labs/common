/**
 * Demo 自检：启动服务 → 打一圈请求 → 手动重跑配置 → 出 OpenAPI → 关闭。
 *
 * ```bash
 * pnpm run smoke
 * ```
 */
// env 必须在 import 框架之前落位：env 模块在首次加载时快照外部注入值
process.env.ENV ??= 'development'
process.env.LOG_LEVEL ??= 'silent'
process.env.APP_GREETING ??= '你好'
process.env.PROFILE_SERVICE_URL ??= 'mem://profile'
process.env.API_PORT = '0'

const { generateOpenApi, refreshConfig, startServer } = await import('@taicode/common-server')
const { server } = await import('./server.ts')
const { DEMO_DURATION_HEADER } = await import('./request-timing/plugin.ts')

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
    headers: {
      authorization: 'Bearer demo-token',
      ...(payload === undefined ? {} : { 'content-type': 'application/json' }),
    },
    body: payload === undefined ? undefined : JSON.stringify(payload),
  })
  const envelope = (await response.json()) as Envelope
  const duration = response.headers.get(DEMO_DURATION_HEADER)
  console.log(`\n${method} ${path} → ${response.status}${duration === null ? '' : `（${duration}ms）`}`)
  console.log(JSON.stringify(envelope, null, 2))
  return envelope
}

console.log(`\n[demo] listening on ${base}`)
console.log(`[demo] plugin decorated app.demoStartedAt = ${new Date(app.demoStartedAt).toISOString()}`)

console.log('\n── 基础 ───────────────────────────────')
await call('GET', '/health')
await call('GET', '/demo/health/get')
await call('GET', '/settings/get')

console.log('\n── 业务：待办 ─────────────────────────')
await call('POST', '/todos/create', { title: '把 demo 跑通' })
const createdEnvelope = await call('POST', '/todos/create', { title: '完成并删掉这一条' })
const createdTodo = createdEnvelope.data as { id: string }
await call('GET', '/todos/list')
await call('GET', '/todos/list?limit=1')
await call('POST', `/todos/complete/${createdTodo.id}`)
await call('DELETE', `/todos/remove/${createdTodo.id}`)

console.log('\n── 错误契约（模块自己翻译，响应层只做映射）──')
await call('POST', '/todos/create', { title: '' })
await call('DELETE', '/todos/remove/not-exist')
await call('GET', '/say/hello/boom')
await call('POST', '/todos/create', { title: 42 })
await call('GET', '/say/hello/Ada')

console.log('\n── 配置热更新 ─────────────────────────')
const before = await call('GET', '/settings/get')
await refreshConfig(app)
const after = await call('GET', '/settings/get')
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
