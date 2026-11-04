// 包根出口（`@taicode/common-server`）：业务侧直接使用的**构件**——
// 路由 / 查询 schema 工厂、请求上下文构造、Redis 缓存、限流实现、Redis 队列。
//
// 目录布局（见 `common/product/designs/create-server/design.md` §7.1）：
// ```
// source/
// ├── core/            核心设计（锁定：不可替换、不可修改，**不对外导出装配**）
// ├── app/             服务入口 barrel（defineServer / startServer / generateOpenApi）
// ├── auth/            可选：鉴权中间件
// ├── cors/            可选：CORS 中间件
// ├── rate-limit/      可选：限流中间件 + 限流实现
// ├── redis/           请求期 Redis / 缓存
// └── redis-queue/     可选：Redis 队列
// ```
//
// 框架自己装配的一切（`createFastify` / `registerCore` / 各 core 单元 / `request.ctx` 装配 /
// 默认中间件预设）都不在这里：**固定下来的东西不再交给外面组装**。
export * from './core/modules/schema/builders.js'
export { createSuccessResponse, createErrorResponse } from './core/modules/response/index.js'
export type { ResponseEnvelope, SuccessResponse } from './core/modules/response/index.js'
export { createContext } from './core/modules/context/index.js'
export type { RequestContext } from './core/modules/context/index.js'
export * from './redis/index.js'
export * from './rate-limit/limiter.js'
export * from './rate-limit/memory-store.js'
export * from './rate-limit/redis-store.js'
export * from './rate-limit/types.js'
export * from './redis-queue/index.js'
