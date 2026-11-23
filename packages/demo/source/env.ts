export interface AppEnv {
  /** 空字符串表示同源（开发期由 vite mock 插件提供 /api） */
  readonly apiBaseUrl: string
}

/** 构建期 env 只在入口读一次，模块拿到的是一份普通对象 */
export function readEnv(): AppEnv {
  return { apiBaseUrl: import.meta.env.VITE_API_BASE_URL ?? '' }
}
