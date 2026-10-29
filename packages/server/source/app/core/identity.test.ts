import { describe, expect, it } from 'vitest'

import { attachServerIdentity, readServerIdentity } from './identity.js'

import type { AppIdentity } from '../types.js'

/**
 * 身份块在 `app` 上的存放（设计 §5.1）。
 *
 * 用 `Symbol` 键存放：**不进公共契约**（不参与 `Object.keys` / JSON / spread），
 * 但框架内置单元（`auth` 权限自注册 / `rateLimit` 前缀）能按需读回。
 */

const identity: AppIdentity = { service: 'account', title: 'Account', version: '1.2.3' }

describe('attachServerIdentity / readServerIdentity', () => {
  it('写入后可读回（同一对象引用，不做拷贝）', () => {
    const app: Record<string, unknown> = {}

    attachServerIdentity(app, identity)

    expect(readServerIdentity(app)).toBe(identity)
  })

  it('不可枚举、不进 JSON、不进 spread：不是公共契约的一部分', () => {
    const app: Record<string, unknown> = { other: 1 }

    attachServerIdentity(app, identity)

    expect(Object.keys(app)).toEqual(['other'])
    expect(Object.getOwnPropertyNames(app)).toEqual(['other'])
    expect(JSON.stringify(app)).toBe('{"other":1}')
    expect({ ...app }).toEqual({ other: 1 })
  })

  it('未挂载 / 非对象入参 → undefined（出 spec 路径的容错）', () => {
    expect(readServerIdentity({})).toBeUndefined()
    expect(readServerIdentity(undefined)).toBeUndefined()
  })

  it('重复挂载以最后一次为准（同一定义可重复装配 / 测试可覆盖）', () => {
    const app: Record<string, unknown> = {}
    const replacement: AppIdentity = { service: 'notice', title: 'Notice', version: '2.0.0' }

    attachServerIdentity(app, identity)
    attachServerIdentity(app, replacement)

    expect(readServerIdentity(app)).toBe(replacement)
  })

  it('跨模块实例可见：键是 `Symbol.for` 全局符号（不依赖同一模块实例）', () => {
    const app: Record<string, unknown> = {}

    attachServerIdentity(app, identity)

    // 与 `Symbol.for('taicode.server/identity')` 等价的全局符号键
    const globalKey = Object.getOwnPropertySymbols(app).find(
      (key) => Symbol.keyFor(key) === 'taicode.server/identity',
    )
    expect(globalKey).toBeDefined()
    expect(Symbol.for('taicode.server/identity')).toBe(globalKey)
  })
})
