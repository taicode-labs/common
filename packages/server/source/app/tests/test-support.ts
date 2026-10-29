import type { ConfigEnv } from '../env.js'
import type { LoggerLike } from '../types.js'

/**
 * 测试公共助手（仅测试使用）。
 *
 * 只放「多个测试文件都要用」的小工具：记录型 logger、测试用 env。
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

/** 测试用 `ConfigEnv`（固定读取约定：`ENV` / `API_PORT` / `LOG_LEVEL` / `DATABASE_URL` / `REDIS_URL`） */
export function createTestConfigEnv(overrides: Partial<ConfigEnv> = {}): ConfigEnv {
  return {
    ENV: 'test',
    API_PORT: '',
    LOG_LEVEL: 'info',
    DATABASE_URL: '',
    REDIS_URL: undefined,
    ...overrides,
  }
}
