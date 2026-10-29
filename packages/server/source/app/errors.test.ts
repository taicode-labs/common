import { describe, expect, it } from 'vitest'

import { SystemError, UserError } from './errors.js'

/**
 * 错误契约（N2 §2.12）。
 *
 * - `status` 是**字面量**（`400` / `500`）：映射表写错直接编译失败；
 * - `is()` 是**类型守卫**，走 `Symbol.for` 品牌（不用 `instanceof`，跨包 / 原型链丢失仍可靠）；
 * - 构造签名 `(type, context?, message?)`。
 */

describe('UserError', () => {
  it('字段：type / context / message，name 固定', () => {
    const context = { field: 'phone' }
    const error = new UserError('INVALID_PHONE', context, '手机号格式不正确')

    expect(error.type).toBe('INVALID_PHONE')
    expect(error.context).toBe(context)
    expect(error.message).toBe('手机号格式不正确')
    expect(error.name).toBe('UserError')
    expect(error).toBeInstanceOf(Error)
  })

  it('省略 context / message 时的缺省', () => {
    const error = new UserError('BAD_INPUT')

    expect(error.context).toBeUndefined()
    expect(error.message).toBe('')
  })

  it('status 固定 400（字面量）', () => {
    expect(new UserError('X').status).toBe(400)
  })

  it('is()：识别自身、拒绝 SystemError 与普通值', () => {
    expect(UserError.is(new UserError('X'))).toBe(true)
    expect(UserError.is(new SystemError('X'))).toBe(false)
    expect(UserError.is(new Error('X'))).toBe(false)
    expect(UserError.is(null)).toBe(false)
    expect(UserError.is('UserError')).toBe(false)
  })

  it('is() 走 Symbol 品牌，不依赖 instanceof：跨包同类错误同样被识别', () => {
    const foreign = Object.assign(new Error('from common-base'), {
      [Symbol.for('@taicode/common/UserError')]: true,
    })

    expect(UserError.is(foreign)).toBe(true)
  })
})

describe('SystemError', () => {
  it('字段：type / context / message，name 固定', () => {
    const context = { cause: 'timeout' }
    const error = new SystemError('DEPENDENCY_TIMEOUT', context, '依赖超时')

    expect(error.type).toBe('DEPENDENCY_TIMEOUT')
    expect(error.context).toBe(context)
    expect(error.message).toBe('依赖超时')
    expect(error.name).toBe('SystemError')
  })

  it('status 固定 500（字面量）', () => {
    expect(new SystemError('X').status).toBe(500)
  })

  it('is()：识别自身、拒绝 UserError 与普通值', () => {
    expect(SystemError.is(new SystemError('X'))).toBe(true)
    expect(SystemError.is(new UserError('X'))).toBe(false)
    expect(SystemError.is(new Error('X'))).toBe(false)
    expect(SystemError.is(undefined)).toBe(false)
    expect(SystemError.is({ type: 'X' })).toBe(false)
  })
})
