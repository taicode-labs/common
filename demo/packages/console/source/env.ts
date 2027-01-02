export interface AppEnv {
  /** 默认同源 /api；生产由 nginx 转发，开发由 Vite 代理到 demo-service。 */
  readonly apiBaseUrl: string
}

/** 构建期 env 只在入口读一次，模块拿到的是一份普通对象 */
export function readEnv(): AppEnv {
  return { apiBaseUrl: import.meta.env.VITE_API_BASE_URL ?? '/api' }
}
