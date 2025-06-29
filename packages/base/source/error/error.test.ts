import { describe, it, expect } from 'vitest'
import { UserError, SystemError, UnknownError } from './error'

declare module './error' {
  interface UserErrorTypes {
    VALIDATION_ERROR: unknown
    TEST_ERROR: unknown
    USER_ERROR: unknown
    REQUIRED_FIELD: unknown
    INVALID_FORMAT: unknown
    OUT_OF_RANGE: unknown
  }
  
  interface SystemErrorTypes {
    DATABASE_ERROR: unknown
    NETWORK_ERROR: unknown
    FILE_ERROR: unknown
    TEST_ERROR: unknown
    SYSTEM_ERROR: unknown
  }
}

describe('UserError', () => {
  describe('constructor', () => {
    it('应该正确创建UserError实例', () => {
      const type = 'VALIDATION_ERROR'
      const message = '输入验证失败'
      const error = new UserError(type, message)

      expect(error).toBeInstanceOf(Error)
      expect(error).toBeInstanceOf(UserError)
      expect(error.name).toBe('UserError')
      expect(error.type).toBe(type)
      expect(error.message).toBe(message)
    })

    it('应该在未提供message时使用空字符串作为默认message', () => {
      const type = 'VALIDATION_ERROR'
      const error = new UserError(type)

      expect(error).toBeInstanceOf(Error)
      expect(error).toBeInstanceOf(UserError)
      expect(error.name).toBe('UserError')
      expect(error.type).toBe(type)
      expect(error.message).toBe('')
    })

    it('应该在提供undefined message时使用空字符串作为默认message', () => {
      const type = 'VALIDATION_ERROR'
      const error = new UserError(type, undefined)

      expect(error).toBeInstanceOf(Error)
      expect(error).toBeInstanceOf(UserError)
      expect(error.name).toBe('UserError')
      expect(error.type).toBe(type)
      expect(error.message).toBe('')
    })

    it('应该在提供空字符串message时保持空字符串', () => {
      const type = 'VALIDATION_ERROR'
      const error = new UserError(type, '')

      expect(error).toBeInstanceOf(Error)
      expect(error).toBeInstanceOf(UserError)
      expect(error.name).toBe('UserError')
      expect(error.type).toBe(type)
      expect(error.message).toBe('')
    })

    it('应该支持ErrorOptions参数', () => {
      const type = 'VALIDATION_ERROR'
      const message = '输入验证失败'
      const cause = new Error('原始错误')
      const error = new UserError(type, message, { cause })

      expect(error.cause).toBe(cause)
    })

    it('应该支持ErrorOptions参数且message为可选', () => {
      const type = 'VALIDATION_ERROR'
      const cause = new Error('原始错误')
      const error = new UserError(type, undefined, { cause })

      expect(error.cause).toBe(cause)
      expect(error.message).toBe('')
    })

    it('应该正确设置错误堆栈信息', () => {
      const error = new UserError('TEST_ERROR', '测试错误')
      expect(error.stack).toBeDefined()
      expect(error.stack).toContain('UserError')
    })
  })

  describe('is', () => {
    it('应该正确识别UserError实例', () => {
      const error = new UserError('TEST_ERROR', '测试错误')
      expect(UserError.is(error)).toBe(true)
    })

    it('应该正确识别非UserError实例', () => {
      const regularError = new Error('普通错误')
      const systemError = new SystemError('SYSTEM_ERROR', '系统错误')
      const unknownError = new UnknownError('未知错误')

      expect(UserError.is(regularError)).toBe(false)
      expect(UserError.is(systemError)).toBe(false)
      expect(UserError.is(unknownError)).toBe(false)
      expect(UserError.is(null)).toBe(false)
      expect(UserError.is(undefined)).toBe(false)
      expect(UserError.is('字符串')).toBe(false)
      expect(UserError.is(123)).toBe(false)
      expect(UserError.is({})).toBe(false)
    })

    it('应该支持类型守卫功能', () => {
      const error: unknown = new UserError('TEST_ERROR', '测试错误')
      
      if (UserError.is(error)) {
        // 在类型守卫内部，error的类型应该被正确推断
        expect(error.type).toBe('TEST_ERROR')
        expect(error.message).toBe('测试错误')
        expect(error.name).toBe('UserError')
      }
    })
  })

  describe('继承行为', () => {
    it('应该正确继承Error的所有属性和方法', () => {
      const error = new UserError('TEST_ERROR', '测试错误')
      
      expect(error.toString()).toContain('测试错误')
      expect(error.toString()).toContain('UserError')
      expect(error instanceof Error).toBe(true)
    })

    it('应该支持Error的标准用法', () => {
      const error = new UserError('TEST_ERROR', '测试错误')
      
      try {
        throw error
      } catch (caught) {
        expect(caught).toBe(error)
        expect(caught).toBeInstanceOf(UserError)
      }
    })
  })
})

describe('SystemError', () => {
  describe('constructor', () => {
    it('应该正确创建SystemError实例', () => {
      const type = 'DATABASE_ERROR'
      const message = '数据库连接失败'
      const error = new SystemError(type, message)

      expect(error).toBeInstanceOf(Error)
      expect(error).toBeInstanceOf(SystemError)
      expect(error.name).toBe('SystemError')
      expect(error.type).toBe(type)
      expect(error.message).toBe(message)
    })

    it('应该在未提供message时使用空字符串作为默认message', () => {
      const type = 'DATABASE_ERROR'
      const error = new SystemError(type)

      expect(error).toBeInstanceOf(Error)
      expect(error).toBeInstanceOf(SystemError)
      expect(error.name).toBe('SystemError')
      expect(error.type).toBe(type)
      expect(error.message).toBe('')
    })

    it('应该在提供undefined message时使用空字符串作为默认message', () => {
      const type = 'DATABASE_ERROR'
      const error = new SystemError(type, undefined)

      expect(error).toBeInstanceOf(Error)
      expect(error).toBeInstanceOf(SystemError)
      expect(error.name).toBe('SystemError')
      expect(error.type).toBe(type)
      expect(error.message).toBe('')
    })

    it('应该在提供空字符串message时保持空字符串', () => {
      const type = 'DATABASE_ERROR'
      const error = new SystemError(type, '')

      expect(error).toBeInstanceOf(Error)
      expect(error).toBeInstanceOf(SystemError)
      expect(error.name).toBe('SystemError')
      expect(error.type).toBe(type)
      expect(error.message).toBe('')
    })

    it('应该支持ErrorOptions参数', () => {
      const type = 'NETWORK_ERROR'
      const message = '网络请求失败'
      const cause = new Error('连接超时')
      const error = new SystemError(type, message, { cause })

      expect(error.cause).toBe(cause)
    })

    it('应该支持ErrorOptions参数且message为可选', () => {
      const type = 'NETWORK_ERROR'
      const cause = new Error('连接超时')
      const error = new SystemError(type, undefined, { cause })

      expect(error.cause).toBe(cause)
      expect(error.message).toBe('')
    })

    it('应该正确设置错误堆栈信息', () => {
      const error = new SystemError('FILE_ERROR', '文件读取失败')
      expect(error.stack).toBeDefined()
      expect(error.stack).toContain('SystemError')
    })
  })

  describe('is', () => {
    it('应该正确识别SystemError实例', () => {
      const error = new SystemError('TEST_ERROR', '测试错误')
      expect(SystemError.is(error)).toBe(true)
    })

    it('应该正确识别非SystemError实例', () => {
      const regularError = new Error('普通错误')
      const userError = new UserError('USER_ERROR', '用户错误')
      const unknownError = new UnknownError('未知错误')

      expect(SystemError.is(regularError)).toBe(false)
      expect(SystemError.is(userError)).toBe(false)
      expect(SystemError.is(unknownError)).toBe(false)
      expect(SystemError.is(null)).toBe(false)
      expect(SystemError.is(undefined)).toBe(false)
      expect(SystemError.is('字符串')).toBe(false)
      expect(SystemError.is(123)).toBe(false)
      expect(SystemError.is({})).toBe(false)
    })

    it('应该支持类型守卫功能', () => {
      const error: unknown = new SystemError('DATABASE_ERROR', '数据库错误')
      
      if (SystemError.is(error)) {
        // 在类型守卫内部，error的类型应该被正确推断
        expect(error.type).toBe('DATABASE_ERROR')
        expect(error.message).toBe('数据库错误')
        expect(error.name).toBe('SystemError')
      }
    })
  })

  describe('继承行为', () => {
    it('应该正确继承Error的所有属性和方法', () => {
      const error = new SystemError('TEST_ERROR', '测试错误')
      
      expect(error.toString()).toContain('测试错误')
      expect(error.toString()).toContain('SystemError')
      expect(error instanceof Error).toBe(true)
    })

    it('应该支持Error的标准用法', () => {
      const error = new SystemError('TEST_ERROR', '测试错误')
      
      try {
        throw error
      } catch (caught) {
        expect(caught).toBe(error)
        expect(caught).toBeInstanceOf(SystemError)
      }
    })
  })
})

describe('UnknownError', () => {
  describe('constructor', () => {
    it('应该正确创建UnknownError实例', () => {
      const message = '发生了未知错误'
      const error = new UnknownError(message)

      expect(error).toBeInstanceOf(Error)
      expect(error).toBeInstanceOf(UnknownError)
      expect(error.name).toBe('UnknownError')
      expect(error.message).toBe(message)
    })

    it('应该支持ErrorOptions参数', () => {
      const message = '未知错误'
      const cause = new Error('原始未知错误')
      const error = new UnknownError(message, { cause })

      expect(error.cause).toBe(cause)
    })

    it('应该正确设置错误堆栈信息', () => {
      const error = new UnknownError('测试未知错误')
      expect(error.stack).toBeDefined()
      expect(error.stack).toContain('UnknownError')
    })
  })

  describe('is', () => {
    it('应该正确识别UnknownError实例', () => {
      const error = new UnknownError('测试错误')
      expect(UnknownError.is(error)).toBe(true)
    })

    it('应该正确识别非UnknownError实例', () => {
      const regularError = new Error('普通错误')
      const userError = new UserError('USER_ERROR', '用户错误')
      const systemError = new SystemError('SYSTEM_ERROR', '系统错误')

      expect(UnknownError.is(regularError)).toBe(false)
      expect(UnknownError.is(userError)).toBe(false)
      expect(UnknownError.is(systemError)).toBe(false)
      expect(UnknownError.is(null)).toBe(false)
      expect(UnknownError.is(undefined)).toBe(false)
      expect(UnknownError.is('字符串')).toBe(false)
      expect(UnknownError.is(123)).toBe(false)
      expect(UnknownError.is({})).toBe(false)
    })
  })

  describe('继承行为', () => {
    it('应该正确继承Error的所有属性和方法', () => {
      const error = new UnknownError('测试错误')
      
      expect(error.toString()).toContain('测试错误')
      expect(error instanceof Error).toBe(true)
    })

    it('应该支持Error的标准用法', () => {
      const error = new UnknownError('测试错误')
      
      try {
        throw error
      } catch (caught) {
        expect(caught).toBe(error)
        expect(caught).toBeInstanceOf(UnknownError)
      }
    })
  })
})

describe('错误类型区分', () => {
  it('三种错误类型应该是不同的类', () => {
    const userError = new UserError('USER_ERROR', '用户错误')
    const systemError = new SystemError('SYSTEM_ERROR', '系统错误')
    const unknownError = new UnknownError('未知错误')

    // 每种错误只能被自己的类型检查函数识别
    expect(UserError.is(userError)).toBe(true)
    expect(SystemError.is(userError)).toBe(false)
    expect(UnknownError.is(userError)).toBe(false)

    expect(UserError.is(systemError)).toBe(false)
    expect(SystemError.is(systemError)).toBe(true)
    expect(UnknownError.is(systemError)).toBe(false)

    expect(UserError.is(unknownError)).toBe(false)
    expect(SystemError.is(unknownError)).toBe(false)
    expect(UnknownError.is(unknownError)).toBe(true)
  })

  it('所有错误类型都应该是Error的实例', () => {
    const userError = new UserError('USER_ERROR', '用户错误')
    const systemError = new SystemError('SYSTEM_ERROR', '系统错误')
    const unknownError = new UnknownError('未知错误')

    expect(userError instanceof Error).toBe(true)
    expect(systemError instanceof Error).toBe(true)
    expect(unknownError instanceof Error).toBe(true)
  })
})

describe('泛型类型支持', () => {
  it('UserError应该支持字符串字面量类型', () => {
    type ValidationErrorType = 'REQUIRED_FIELD' | 'INVALID_FORMAT' | 'OUT_OF_RANGE'
    
    const error = new UserError<ValidationErrorType>('REQUIRED_FIELD', '字段必填')
    
    expect(error.type).toBe('REQUIRED_FIELD')
    expect(UserError.is<ValidationErrorType>(error)).toBe(true)
  })

  it('SystemError应该支持字符串字面量类型', () => {
    type SystemErrorType = 'DATABASE_ERROR' | 'NETWORK_ERROR' | 'FILE_ERROR'
    
    const error = new SystemError<SystemErrorType>('DATABASE_ERROR', '数据库连接失败')
    
    expect(error.type).toBe('DATABASE_ERROR')
    expect(SystemError.is<SystemErrorType>(error)).toBe(true)
  })
})
