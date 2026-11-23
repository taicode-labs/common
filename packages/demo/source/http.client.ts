import { defineWebModule } from '@taicode/common-web/module'

import type { AppEnv } from './env.js'

export interface HttpClient {
  readonly baseUrl: string
  get<T>(path: string): Promise<T>
  post<T>(path: string, body: unknown): Promise<T>
}

function createHttpClient(baseUrl: string): HttpClient {
  const request = async <T>(path: string, init?: RequestInit): Promise<T> => {
    const response = await fetch(`${baseUrl}${path}`, init)
    if (!response.ok) {
      throw new Error(`${init?.method ?? 'GET'} ${path} 失败：${response.status} ${response.statusText}`)
    }
    return (await response.json()) as T
  }

  return {
    baseUrl,
    get: <T>(path: string) => request<T>(path),
    post: <T>(path: string, body: unknown) => request<T>(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  }
}

/** client 模块：唯一能读 env 的层；它的值就是配置好的接口客户端 */
export const http = defineWebModule<'client', 'http', HttpClient, [], AppEnv>('client', {
  name: 'http',
  create: ({ env }) => createHttpClient(env.apiBaseUrl),
})
