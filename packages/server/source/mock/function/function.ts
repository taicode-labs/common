/**
 * mockFunction 主要用于在不依赖特定测试工具（如 jest、vitest）的情况下
 * 实现通用的 mock 能力，便于在多种环境下进行函数模拟、调用记录和行为控制。
 * 适用于需要脱离测试框架、或在生产/脚本环境下也能复用的场景。
 */

/**
 * Mock 函数接口
 */
interface MockFunction {
  (...args: any[]): any
  mockCalls: any[][]
  mockResults: Array<{ type: 'return' | 'throw', value: any }>
  mockImplementation: (fn: Function) => MockFunction
  mockReturnValue: (value: any) => MockFunction
  mockResolvedValue: (value: any) => MockFunction
  mockRejectedValue: (error: any) => MockFunction
  mockClear: () => void
  mockReset: () => void
}

/**
 * 创建 Mock 函数
 * 可记录调用参数、返回值、异常，并支持动态切换实现、固定返回、异步返回、异常抛出等能力。
 * 适合在无测试框架依赖的环境下灵活使用。
 */
export function mockFunction(implementation?: Function): MockFunction {
  const mockCalls: any[][] = []
  const mockResults: Array<{ type: 'return' | 'throw', value: any }> = []
  let mockImpl: Function | undefined = implementation

  const mockFn = function(...args: any[]) {
    mockCalls.push(args)
    
    if (mockImpl) {
      try {
        const result = mockImpl(...args)
        mockResults.push({ type: 'return', value: result })
        return result
      } catch (error) {
        mockResults.push({ type: 'throw', value: error })
        throw error
      }
    }
    
    return undefined
  } as MockFunction

  mockFn.mockCalls = mockCalls
  mockFn.mockResults = mockResults
  
  mockFn.mockImplementation = (fn: Function) => {
    mockImpl = fn
    return mockFn
  }
  
  mockFn.mockReturnValue = (value: any) => {
    mockImpl = () => value
    return mockFn
  }
  
  mockFn.mockResolvedValue = (value: any) => {
    mockImpl = () => Promise.resolve(value)
    return mockFn
  }
  
  mockFn.mockRejectedValue = (error: any) => {
    mockImpl = () => Promise.reject(error)
    return mockFn
  }
  
  mockFn.mockClear = () => {
    mockCalls.length = 0
    mockResults.length = 0
  }
  
  mockFn.mockReset = () => {
    mockCalls.length = 0
    mockResults.length = 0
    mockImpl = implementation
  }
  
  return mockFn
}
