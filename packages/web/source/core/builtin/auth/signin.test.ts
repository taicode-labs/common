import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { DefaultSigninService } from './signin.js'
import type { SigninApi } from './signin.js'
import type { SigninCheckResult, SigninTicket } from './index.js'

// Mock localStorage
const localStorageMock = (() => {
  let store: Record<string, string> = {}

  return {
    getItem: (key: string) => store[key] || null,
    setItem: (key: string, value: string) => {
      store[key] = value
    },
    removeItem: (key: string) => {
      delete store[key]
    },
    clear: () => {
      store = {}
    }
  }
})()

Object.defineProperty(window, 'localStorage', {
  value: localStorageMock,
  writable: true
})

describe('DefaultSigninService', () => {
  let service: DefaultSigninService
  let mockApi: SigninApi

  const mockTicket: SigninTicket = {
    ticket: 'test-ticket-123',
    signinUrl: 'https://example.com/signin',
    expiredTime: new Date(Date.now() + 10 * 60 * 1000).toISOString() // 10 分钟后过期
  }

  const mockPendingCheck: SigninCheckResult = {
    status: 'Pending'
  }

  const mockFinishedCheck: SigninCheckResult = {
    status: 'Finished',
    token: 'test-token-456'
  }

  beforeEach(() => {
    localStorageMock.clear()
    vi.clearAllTimers()
    
    mockApi = {
      applySignin: vi.fn().mockResolvedValue({
        isError: () => false,
        value: mockTicket
      }),
      checkStatus: vi.fn().mockResolvedValue({
        isError: () => false,
        value: mockPendingCheck
      }),
      onSuccess: vi.fn(),
      onCancel: vi.fn()
    }

    service = new DefaultSigninService(mockApi, {
      pollInterval: 100,
      errorAutoCloseDelay: 1000,
      successDisplayDuration: 500
    })
  })

  afterEach(() => {
    service.dispose()
  })

  describe('状态持久化', () => {
    it('应该直接使用申请票据接口返回的登录地址', async () => {
      await service.init()

      const url = await service.start()

      expect(url).toBe(mockTicket.signinUrl)
      expect(service.signinUrl).toBe(mockTicket.signinUrl)
    })

    it('票据缺少登录地址时应该报错而不是自行拼接', async () => {
      mockApi.applySignin = vi.fn().mockResolvedValue({
        isError: () => false,
        value: { ...mockTicket, signinUrl: '' }
      })
      service = new DefaultSigninService(mockApi)
      await service.init()

      const url = await service.start()

      expect(url).toBeNull()
      expect(service.dialogStatus).toBe('error')
    })

    it('应该在状态变化时自动保存到 localStorage', async () => {
      await service.init()

      // 开始登录流程
      await service.start()

      // 等待状态保存 (reaction 有 100ms delay)
      await new Promise(resolve => setTimeout(resolve, 150))

      // 验证 localStorage 中有保存的状态
      const saved = localStorageMock.getItem('__signin_service_state__')
      expect(saved).toBeTruthy()

      const state = JSON.parse(saved!)
      expect(state.ticket).toEqual(mockTicket)
      expect(state.dialogStatus).toBe('waiting')
    })

    it('应该在初始化时恢复之前保存的状态', async () => {
      // 模拟已保存的状态
      const savedState = {
        ticket: mockTicket,
        dialogStatus: 'waiting',
        errorMessage: '',
        timestamp: Date.now()
      }
      localStorageMock.setItem('__signin_service_state__', JSON.stringify(savedState))

      // 创建新的服务实例
      const newService = new DefaultSigninService(mockApi)
      await newService.init()

      // 验证状态已恢复
      expect(newService.hasActiveTicket).toBe(true)
      expect(newService.dialogStatus).toBe('waiting')
      expect(newService.signinUrl).toBe(mockTicket.signinUrl)

      newService.dispose()
    })

    it('应该在票据过期时不恢复状态', async () => {
      // 模拟已过期的票据
      const expiredTicket: SigninTicket = {
        ...mockTicket,
        expiredTime: new Date(Date.now() - 1000).toISOString() // 已过期
      }

      const savedState = {
        ticket: expiredTicket,
        dialogStatus: 'waiting',
        errorMessage: '',
        timestamp: Date.now()
      }
      localStorageMock.setItem('__signin_service_state__', JSON.stringify(savedState))

      // 创建新的服务实例
      const newService = new DefaultSigninService(mockApi)
      await newService.init()

      // 验证状态未恢复
      expect(newService.hasActiveTicket).toBe(false)
      expect(newService.dialogStatus).toBe('idle')

      // 验证 localStorage 已清理
      expect(localStorageMock.getItem('__signin_service_state__')).toBeNull()

      newService.dispose()
    })

    it('应该在登录成功后清理持久化状态', async () => {
      await service.init()
      await service.start()

      // 等待状态保存
      await new Promise(resolve => setTimeout(resolve, 150))
      expect(localStorageMock.getItem('__signin_service_state__')).toBeTruthy()

      // 模拟登录成功
      mockApi.checkStatus = vi.fn().mockResolvedValue({
        isError: () => false,
        value: mockFinishedCheck
      })

      // 等待轮询检测到成功状态
      await new Promise(resolve => setTimeout(resolve, 200))

      // 等待成功处理完成
      await new Promise(resolve => setTimeout(resolve, 600))

      // 验证状态已清理
      expect(localStorageMock.getItem('__signin_service_state__')).toBeNull()
    })

    it('应该在取消登录后清理持久化状态', async () => {
      await service.init()
      await service.start()

      // 等待状态保存
      await new Promise(resolve => setTimeout(resolve, 150))
      expect(localStorageMock.getItem('__signin_service_state__')).toBeTruthy()

      // 取消登录
      await service.cancel()

      // 验证状态已清理
      expect(localStorageMock.getItem('__signin_service_state__')).toBeNull()
      expect(service.dialogStatus).toBe('idle')
    })
  })

  describe('页面刷新场景', () => {
    it('应该在页面刷新后继续轮询检查登录状态', async () => {
      // 第一次会话：开始登录
      await service.init()
      await service.start()
      
      // 等待状态保存
      await new Promise(resolve => setTimeout(resolve, 150))
      
      // 模拟页面刷新 - 保存 localStorage（浏览器刷新时不会调用 dispose，但会保留 localStorage）
      const savedData = localStorageMock.getItem('__signin_service_state__')
      service.dispose()
      localStorageMock.setItem('__signin_service_state__', savedData!)

      // 创建新服务实例（模拟页面重新加载）
      const newService = new DefaultSigninService(mockApi, {
        pollInterval: 100,
        errorAutoCloseDelay: 1000,
        successDisplayDuration: 500
      })
      await newService.init()

      // 验证状态已恢复且开始轮询
      expect(newService.dialogStatus).toBe('waiting')
      expect(newService.hasActiveTicket).toBe(true)

      // 验证轮询正在进行
      expect(mockApi.checkStatus).toHaveBeenCalled()

      newService.dispose()
    })

    it('应该在页面刷新后显示登录弹窗', async () => {
      // 第一次会话：开始登录
      await service.init()
      await service.start()
      
      // 等待状态保存
      await new Promise(resolve => setTimeout(resolve, 150))
      
      expect(service.isDialogOpen).toBe(true)
      
      // 模拟页面刷新 - 保存 localStorage（浏览器刷新时不会调用 dispose，但会保留 localStorage）
      const savedData = localStorageMock.getItem('__signin_service_state__')
      service.dispose()
      localStorageMock.setItem('__signin_service_state__', savedData!)

      // 创建新服务实例
      const newService = new DefaultSigninService(mockApi)
      await newService.init()

      // 验证弹窗仍然显示
      expect(newService.isDialogOpen).toBe(true)
      expect(newService.dialogStatus).toBe('waiting')

      newService.dispose()
    })
  })

  describe('错误处理', () => {
    it('应该处理 localStorage 损坏的数据', async () => {
      // 保存无效的 JSON
      localStorageMock.setItem('__signin_service_state__', 'invalid json')

      const newService = new DefaultSigninService(mockApi)
      await newService.init()

      // 应该优雅处理并从 idle 状态开始
      expect(newService.dialogStatus).toBe('idle')
      expect(newService.hasActiveTicket).toBe(false)

      newService.dispose()
    })

    it('应该在恢复状态失败时清理 localStorage', async () => {
      localStorageMock.setItem('__signin_service_state__', 'invalid json')

      const newService = new DefaultSigninService(mockApi)
      await newService.init()

      // 验证已清理
      expect(localStorageMock.getItem('__signin_service_state__')).toBeNull()

      newService.dispose()
    })
  })
})
