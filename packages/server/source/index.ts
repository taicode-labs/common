// 包根出口（`@taicode/common-server`）：核心机制 + 三个可选子包。
//
// **标准插件（`cors` / `auth` / `requestLimit`）不在出口里**：它们由 `standardPlugins` 模块
// 在装配时默认安装，业务既不需要 `register`，也就不该拿到 `authPlugin` / `corsPlugin` /
// `rateLimitPlugin` 这些句柄——能拿到就会被手工再注册一遍，顺序与状态归属都失去唯一真源。
// `plugins/` 是 core 装配流程的实现细节（`core → plugins` 单向依赖 `standard-plugins.ts`）。
export * from './core/index.js'
export * from './redis/index.js'
export * from './redis-queue/index.js'
export * from './schema/index.js'
