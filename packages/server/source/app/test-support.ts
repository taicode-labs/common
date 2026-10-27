import type { ConfigEnv } from './env.js'
import type { DatabaseModule, LoggerLike } from './types.js'

/**
 * 测试公共助手（仅测试使用）。
 *
 * 只放「多个测试文件都要用」的小工具：记录型 logger、假数据层。
 * 断言与业务语义一律写在各自 `*.test.ts` 内，避免助手文件成为第二真相源。
 */

export interface LogEntry {
  level: 'debug' | 'info' | 'warn' | 'error'
  obj: unknown
  msg?: string
}

/** 记录型 logger：满足 `LoggerLike`，便于断言「被调用了 / 在什么级别」 */
export interface RecordingLogger extends LoggerLike {
  readonly entries: LogEntry[]
}

export function createRecordingLogger(): RecordingLogger {
  const entries: LogEntry[] = []
  const record =
    (level: LogEntry['level']) =>
    (obj: unknown, msg?: string): void => {
      entries.push({ level, obj, msg })
    }
  return {
    entries,
    debug: record('debug'),
    info: record('info'),
    warn: record('warn'),
    error: record('error'),
  }
}

export interface FakeDatabaseCalls {
  createClient: number
  classifyError: number
  dispose: number
}

export interface FakeDatabaseModule<Client> extends DatabaseModule<Client> {
  readonly calls: FakeDatabaseCalls
}

/**
 * 测试用假数据层（不依赖真实 Postgres）。
 *
 * `createClient` 只返回既有对象（构造但不建连，对齐规则 A），并记录调用次数，
 * 供「`generateOpenApi` 会构造 client 但不建连」这类断言使用。
 */
export function createFakeDatabaseModule<Client>(client: Client): FakeDatabaseModule<Client> {
  const calls: FakeDatabaseCalls = { createClient: 0, classifyError: 0, dispose: 0 }
  return {
    calls,
    createClient: () => {
      calls.createClient += 1
      return client
    },
    classifyError: () => {
      calls.classifyError += 1
      return null
    },
    dispose: () => {
      calls.dispose += 1
    },
  }
}

/** 测试用 `ConfigEnv`（固定三项读取约定） */
export function createTestConfigEnv(overrides: Partial<ConfigEnv> = {}): ConfigEnv {
  return { ENV: 'test', API_PORT: '', LOG_LEVEL: 'info', ...overrides }
}
