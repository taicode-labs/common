import { defineClient } from '@taicode/common-web/core'

import type { FetchLike } from '@taicode/common-web/core'
import type { AppEnv } from './env.js'

export interface HttpClient {
  readonly baseUrl: string
  get<T>(path: string): Promise<T>
  post<T>(path: string, body: unknown): Promise<T>
}

function createHttpClient(baseUrl: string, request: FetchLike): HttpClient {
  const send = async <T>(path: string, init?: RequestInit): Promise<T> => {
    const response = await request(`${baseUrl}${path}`, init)
    if (!response.ok) {
      throw new Error(`${init?.method ?? 'GET'} ${path} 失败：${response.status} ${response.statusText}`)
    }
    return (await response.json()) as T
  }

  return {
    baseUrl,
    get: <T>(path: string) => send<T>(path),
    post: <T>(path: string, body: unknown) => send<T>(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  }
}

/** client 模块：业务的请求边界；用 ctx.fetch（= platform.fetch）构造接口客户端 */
export const http = defineClient<'http', HttpClient, [], AppEnv>({
  name: 'http',
  create: ({ env, fetch }) => createHttpClient(env.apiBaseUrl, fetch),
})
