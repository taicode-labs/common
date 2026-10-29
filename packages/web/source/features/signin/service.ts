import { computed, observable, runInAction, reaction } from 'mobx'
import { Service, debounce, Disposer } from '@taicode/common-base'

import type { SigninApi, ApplySigninResult, CheckStatusResult, SigninStatus } from './types.js'

export type SigninDialogStatus = 'idle' | 'opening' | 'waiting' | 'success' | 'error' | 'cancelled' | 'expired'

/**
 * 登录服务配置
 */
export interface SigninServiceConfig {
  /** 票据轮询间隔（毫秒），默认 2000ms */
  pollInterval?: number
  /** 错误自动关闭延迟（毫秒），默认 3000ms */
  errorAutoCloseDelay?: number
  /** 成功状态显示时长（毫秒），默认 1500ms */
  successDisplayDuration?: number
}

/**
 * 可持久化的状态
 */
interface PersistedState {
  ticket: ApplySigninResult | null
  dialogStatus: SigninDialogStatus
  errorMessage: string
  timestamp: number
}

const DEFAULT_CONFIG: Required<SigninServiceConfig> = {
  pollInterval: 2000,
  errorAutoCloseDelay: 3000,
  successDisplayDuration: 1500
}

const STORAGE_KEY = '__signin_service_state__'

export class SigninService extends Service {
  @observable
  public accessor inited: boolean = false

  private isPolling: boolean = false
  private readonly disposer = new Disposer()
  private readonly apiConfig: SigninApi
  private readonly config: Required<SigninServiceConfig>
  private pollingTimer: ReturnType<typeof setTimeout> | null = null

  @observable.ref
  private accessor check: CheckStatusResult | null = null

  @observable.ref
  private accessor ticket: ApplySigninResult | null = null

  // UI 状态管理
  @observable
  public accessor dialogStatus: SigninDialogStatus = 'idle'

  @observable
  public accessor errorMessage: string = ''

  constructor(apiConfig: SigninApi, config: SigninServiceConfig = {}) {
    super()
    this.apiConfig = apiConfig
    this.config = { ...DEFAULT_CONFIG, ...config }
  }

  @computed
  public get status(): SigninStatus | null {
    if (this.ticket == null) return null
    if (this.check == null) return null
    return this.check.status
  }

  @computed
  public get signinUrl(): string | null {
    return this.ticket?.signinUrl ?? null
  }

  @computed
  public get isDialogOpen(): boolean {
    return this.dialogStatus !== 'idle'
  }

  @computed
  public get hasActiveTicket(): boolean {
    return this.ticket != null
  }

  /**
   * 检查票据是否过期
   */
  private isTicketExpired(ticket: ApplySigninResult): boolean {
    const expiredTime = new Date(ticket.expiredTime)
    return new Date() > expiredTime
  }

  /**
   * 保存状态到 localStorage
   */
  private saveState() {
    if (typeof window === 'undefined' || !window.localStorage) return

    try {
      const state: PersistedState = {
        ticket: this.ticket,
        dialogStatus: this.dialogStatus,
        errorMessage: this.errorMessage,
        timestamp: Date.now()
      }
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
    } catch (error) {
      console.warn('Failed to save signin state:', error)
    }
  }

  /**
   * 从 localStorage 恢复状态
   */
  private restoreState(): boolean {
    if (typeof window === 'undefined' || !window.localStorage) return false

    try {
      const data = localStorage.getItem(STORAGE_KEY)
      if (!data) return false

      const state: PersistedState = JSON.parse(data)

      // 检查票据是否存在且未过期（使用票据本身的过期时间）
      if (state.ticket && !this.isTicketExpired(state.ticket)) {
        runInAction(() => {
          this.ticket = state.ticket
          this.dialogStatus = state.dialogStatus
          this.errorMessage = state.errorMessage
        })

        // 如果是等待或打开中状态，恢复轮询并显示弹窗
        if (state.dialogStatus === 'waiting' || state.dialogStatus === 'opening') {
          // 确保弹窗显示
          runInAction(() => {
            this.dialogStatus = 'waiting'
          })
          this.watchTicketStatus()
        }

        return true
      }

      // 票据无效或过期，清理状态
      this.clearPersistedState()
      return false
    } catch (error) {
      console.warn('Failed to restore signin state:', error)
      this.clearPersistedState()
      return false
    }
  }

  /**
   * 清理持久化状态
   */
  private clearPersistedState() {
    if (typeof window === 'undefined' || !window.localStorage) return

    try {
      localStorage.removeItem(STORAGE_KEY)
    } catch (error) {
      console.warn('Failed to clear signin state:', error)
    }
  }

  /**
   * 设置错误状态
   */
  private setError(message: string, autoClose: boolean = true) {
    runInAction(() => {
      this.dialogStatus = 'error'
      this.errorMessage = message
    })

    if (autoClose) {
      setTimeout(() => {
        if (this.dialogStatus === 'error') {
          runInAction(() => this.dialogStatus = 'idle')
        }
      }, this.config.errorAutoCloseDelay)
    }
  }

  /**
   * 停止票据状态轮询
   */
  private stopPolling() {
    this.isPolling = false
    if (this.pollingTimer) {
      clearTimeout(this.pollingTimer)
      this.pollingTimer = null
    }
  }

  /**
   * 处理认证成功
   */
  private async handleAuthSuccess(token: string) {
    try {
      runInAction(() => {
        this.ticket = null
        this.dialogStatus = 'success'
      })
      this.clearPersistedState()

      // 显示成功状态一段时间
      await new Promise(resolve => setTimeout(resolve, this.config.successDisplayDuration))

      if (this.apiConfig.onSuccess) {
        await this.apiConfig.onSuccess(token)
      }

      runInAction(() => {
        this.dialogStatus = 'idle'
        this.errorMessage = ''
      })
    } catch (error) {
      console.error('Auth success handler failed:', error)
      this.setError('Failed to complete authentication')
    }
  }

  /**
   * 轮询检查票据状态
   */
  private async watchTicketStatus() {
    if (!this.ticket || this.isPolling) return

    this.isPolling = true

    const poll = async () => {
      if (!this.ticket || !this.isPolling) {
        this.stopPolling()
        return
      }

      try {
        // 检查票据是否过期
        if (this.isTicketExpired(this.ticket)) {
          this.stopPolling()
          this.setError('Ticket expired')
          return
        }

        // 调用外部提供的检查方法
        const result = await this.apiConfig.checkStatus(this.ticket.ticket)

        // 检查是否有错误
        if (result.isError()) {
          console.error('Check ticket failed:', result.error)
          // API 调用失败，继续轮询
          this.scheduleNextPoll(poll)
          return
        }

        const check = result.value

        // 更新检查结果
        runInAction(() => this.check = check)

        // 根据状态处理
        switch (check.status) {
          case 'Finished':
            this.stopPolling()
            if (check.token) {
              await this.handleAuthSuccess(check.token)
            } else {
              this.setError('Authentication completed but no token received')
            }
            break

          case 'Cancelled':
            this.stopPolling()

            runInAction(() => {
              this.dialogStatus = 'cancelled'
              this.ticket = null
            })
            this.clearPersistedState()

            // 调用 onCancel 回调
            if (this.apiConfig.onCancel) {
              try {
                await this.apiConfig.onCancel()
              } catch (error) {
                console.error('Cancel handler error:', error)
              }
            }

            // 显示取消状态后自动关闭
            setTimeout(() => {
              if (this.dialogStatus === 'cancelled') {
                runInAction(() => this.dialogStatus = 'idle')
              }
            }, this.config.errorAutoCloseDelay)
            break

          case 'Expired':
            this.stopPolling()
            runInAction(() => {
              this.dialogStatus = 'expired'
              this.ticket = null
            })
            this.clearPersistedState()

            // 显示过期状态后自动关闭
            setTimeout(() => {
              if (this.dialogStatus === 'expired') {
                runInAction(() => this.dialogStatus = 'idle')
              }
            }, this.config.errorAutoCloseDelay)
            break

          case 'Pending':
            // 继续轮询
            this.scheduleNextPoll(poll)
            break

          default:
            // 未知状态，继续轮询
            this.scheduleNextPoll(poll)
        }
      } catch (error) {
        console.error('Ticket polling error:', error)
        // 出错继续轮询，避免暂时性网络问题导致整个流程中断
        this.scheduleNextPoll(poll)
      }
    }

    // 开始轮询
    poll()
  }

  /**
   * 安排下一次轮询
   */
  private scheduleNextPoll(pollFn: () => Promise<void>) {
    if (!this.isPolling) return

    this.pollingTimer = setTimeout(() => {
      pollFn()
    }, this.config.pollInterval)
  }

  /**
   * 开始登录流程
   */
  @debounce(100)
  async start(): Promise<string | null> {
    // 防止重复启动
    if (this.dialogStatus !== 'idle') {
      console.warn('Login already in progress')
      return null
    }

    runInAction(() => {
      this.dialogStatus = 'opening'
      this.errorMessage = ''
    })

    try {
      // 调用外部提供的申请票据方法
      const result = await this.apiConfig.applySignin()

      // 检查是否有错误
      if (result.isError()) {
        this.setError(result.error.message || 'Failed to get signin ticket')
        return null
      }

      const ticket = result.value

      // 验证票据有效性
      if (this.isTicketExpired(ticket)) {
        this.setError('Received expired ticket')
        return null
      }

      runInAction(() => {
        this.check = null
        this.ticket = ticket
        this.dialogStatus = 'waiting'
      })

      // 开始轮询
      this.watchTicketStatus()

      return this.signinUrl
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error'
      this.setError(message)
      return null
    }
  }

  /**
   * 关闭对话框
   */
  @debounce(100)
  async closeDialog() {
    this.stopPolling()
    this.clearPersistedState()
    runInAction(() => {
      this.dialogStatus = 'idle'
      this.errorMessage = ''
    })
  }

  /**
   * 取消登录流程
   */
  @debounce(100)
  async cancel() {
    this.stopPolling()

    // 调用 onCancel 回调
    if (this.apiConfig.onCancel) {
      try {
        await this.apiConfig.onCancel()
      } catch (error) {
        console.error('Cancel handler error:', error)
      }
    }

    this.clearPersistedState()
    runInAction(() => {
      this.ticket = null
      this.check = null
      this.dialogStatus = 'idle'
      this.errorMessage = ''
    })
  }

  /**
   * 初始化服务
   */
  @debounce(100)
  public async init(): Promise<boolean> {
    // 清理不登记到 disposer：`Disposer.dispose()` 是异步的（逐项 await），
    // 而 `dispose()` 必须**同步**把持久化状态清掉（调用方通常不 await `dispose()`）。
    // 延迟清理会把 `dispose()` 之后写入的持久化状态一并抹掉。

    // 监听状态变化并自动保存
    this.disposer.add(reaction(
      () => ({
        ticket: this.ticket,
        dialogStatus: this.dialogStatus,
        errorMessage: this.errorMessage
      }),
      () => {
        // 只在需要恢复的状态时保存（等待或打开中且有有效票据）
        if (this.ticket && (this.dialogStatus === 'waiting' || this.dialogStatus === 'opening')) {
          this.saveState()
        } else {
          this.clearPersistedState()
        }
      },
      { delay: 100 }))

    // 尝试恢复持久化状态
    this.restoreState()

    return true
  }

  /**
   * 清理资源
   */
  private cleanup() {
    this.stopPolling()
    this.clearPersistedState()
    runInAction(() => {
      this.ticket = null
      this.check = null
      this.dialogStatus = 'idle'
      this.errorMessage = ''
    })
  }

  /**
   * 销毁服务
   *
   * 顺序固定：先**同步** cleanup（清持久化状态 / 停轮询 / 复位 observable），再 flush disposer
   * （释放 reaction）。反过来说：`cleanup` 不能进 `disposer` —— 那样它会晚一个微任务才跑。
   */
  public dispose() {
    this.cleanup()
    void this.disposer.dispose()
  }
}
