import { debounce } from '@taicode/common-base'

import { ServiceStore } from '../../core/builtin/state/index.js'
import { localStorageStore } from '../../core/builtin/platform/store.js'

import type { CatchResult } from '@taicode/common-base'
import type {
  WebSigninCheck,
  WebSigninDialogStatus,
  WebSigninService,
  WebSigninState,
  WebSigninStatus,
  WebSigninTicket,
} from '../../core/builtin/auth/index.js'
import type { KeyValueStore } from '../../core/builtin/platform/store.js'

export type SigninStatus = WebSigninStatus
export type SigninDialogStatus = WebSigninDialogStatus
export type ApplySigninResult = WebSigninTicket
export type CheckStatusResult = WebSigninCheck
export type SigninState = WebSigninState

export interface SigninApiError {
  readonly message: string
  readonly code?: string
  readonly cause?: unknown
}

export interface SigninApi {
  onCancel?: () => Promise<void> | void
  onSuccess?: (token: string) => Promise<void> | void
  applySignin: () => Promise<CatchResult<ApplySigninResult, SigninApiError>>
  checkStatus: (ticket: string) => Promise<CatchResult<CheckStatusResult, SigninApiError>>
}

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
  /** 持久化存储；默认浏览器实现（localStorage，不可用时退回内存） */
  store?: KeyValueStore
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

/** 登录流程配置：票据 API + 轮询与展示参数 */
export interface AuthSigninOptions extends SigninApi, SigninServiceConfig {}

const INITIAL_STATE: SigninState = {
  ready: false,
  dialogStatus: 'idle',
  errorMessage: '',
  ticket: null,
  check: null,
  pollCount: 0,
  lastCheckedAt: null,
  nextCheckAt: null,
  lastCheckError: '',
}

const DEFAULT_CONFIG: Required<SigninServiceConfig> = {
  pollInterval: 2000,
  errorAutoCloseDelay: 3000,
  successDisplayDuration: 1500,
  store: localStorageStore,
}

const STORAGE_KEY = '__signin_service_state__'

/**
 * 登录服务：票据申请、状态轮询、弹窗状态与持久化。
 *
 * 继承 `ServiceStore`：订阅与快照缓存由基类负责；状态变化显式 `commit`（内部 `emit`），
 * 不再依赖状态库的 reaction 自动保存。
 */
export class SigninService extends ServiceStore<SigninState> implements WebSigninService {

  private state: SigninState = INITIAL_STATE

  private isPolling: boolean = false
  private readonly apiConfig: SigninApi
  private readonly config: Required<SigninServiceConfig>
  private pollingTimer: ReturnType<typeof setTimeout> | null = null

  constructor(apiConfig: SigninApi, config: SigninServiceConfig = {}) {
    super()
    this.apiConfig = apiConfig
    this.config = { ...DEFAULT_CONFIG, ...config }
  }

  /** 状态全部收在 `state` 上；订阅与快照缓存由基类负责 */
  protected build(): SigninState {
    return this.state
  }

  public get ready(): boolean {
    return this.state.ready
  }

  public get check(): CheckStatusResult | null {
    return this.state.check
  }

  public get ticket(): ApplySigninResult | null {
    return this.state.ticket
  }

  public get dialogStatus(): SigninDialogStatus {
    return this.state.dialogStatus
  }

  public get errorMessage(): string {
    return this.state.errorMessage
  }

  public get status(): SigninStatus | null {
    if (this.ticket == null) return null
    if (this.check == null) return null
    return this.check.status
  }

  public get signinUrl(): string | null {
    return this.ticket?.signinUrl ?? null
  }

  public get isDialogOpen(): boolean {
    return this.dialogStatus !== 'idle'
  }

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
   * 提交状态变更并通知订阅者；`persist` 为 false 时只更新内存状态
   */
  private commit(patch: Partial<SigninState>, persist: boolean = true): void {
    this.state = { ...this.state, ...patch }
    this.emit()
    if (persist) this.persist()
  }

  /**
   * 只在需要恢复的状态时保存（等待或打开中且有有效票据），否则清理
   */
  private persist(): void {
    if (this.ticket && (this.dialogStatus === 'waiting' || this.dialogStatus === 'opening')) {
      this.saveState()
    } else {
      this.clearPersistedState()
    }
  }

  /**
   * 保存状态到平台存储
   */
  private saveState() {
    try {
      const state: PersistedState = {
        ticket: this.ticket,
        dialogStatus: this.dialogStatus,
        errorMessage: this.errorMessage,
        timestamp: Date.now()
      }
      this.config.store.set(STORAGE_KEY, JSON.stringify(state))
    } catch (error) {
      console.warn('Failed to save signin state:', error)
    }
  }

  /**
   * 从平台存储恢复状态
   */
  private restoreState(): boolean {
    try {
      const data = this.config.store.get(STORAGE_KEY)
      if (!data) return false

      const state: PersistedState = JSON.parse(data)

      // 检查票据是否存在且未过期（使用票据本身的过期时间）
      if (state.ticket && !this.isTicketExpired(state.ticket)) {
        this.commit({
          ticket: state.ticket,
          dialogStatus: state.dialogStatus,
          errorMessage: state.errorMessage,
        }, false)

        // 如果是等待或打开中状态，恢复轮询并显示弹窗
        if (state.dialogStatus === 'waiting' || state.dialogStatus === 'opening') {
          // 确保弹窗显示
          this.commit({ dialogStatus: 'waiting' }, false)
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
    try {
      this.config.store.remove(STORAGE_KEY)
    } catch (error) {
      console.warn('Failed to clear signin state:', error)
    }
  }

  /**
   * 设置错误状态
   */
  private setError(message: string, autoClose: boolean = true) {
    this.commit({ dialogStatus: 'error', errorMessage: message })

    if (autoClose) {
      setTimeout(() => {
        if (this.dialogStatus === 'error') {
          this.commit({ dialogStatus: 'idle' })
        }
      }, this.config.errorAutoCloseDelay)
    }
  }

  /**
   * 停止票据状态轮询
   */
  private stopPolling() {
    this.isPolling = false
    if (this.state.nextCheckAt !== null) this.commit({ nextCheckAt: null }, false)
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
      this.commit({ ticket: null, dialogStatus: 'success' })
      this.clearPersistedState()

      // 显示成功状态一段时间
      await new Promise(resolve => setTimeout(resolve, this.config.successDisplayDuration))

      if (this.apiConfig.onSuccess) {
        await this.apiConfig.onSuccess(token)
      }

      this.commit({ dialogStatus: 'idle', errorMessage: '' })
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

        // 每次真正发起检查时递增计数，让等待态能展示后台轮询节奏
        this.commit({
          pollCount: this.state.pollCount + 1,
          lastCheckedAt: Date.now(),
          nextCheckAt: null,
        }, false)

        // 调用外部提供的检查方法
        const result = await this.apiConfig.checkStatus(this.ticket.ticket)

        // 检查是否有错误
        if (result.isError()) {
          console.error('Check ticket failed:', result.error)
          // API 调用失败，继续轮询；等待态据此提示「正在自动重试」
          this.commit({ lastCheckError: result.error.message || 'CHECK_STATUS_FAILED' }, false)
          this.scheduleNextPoll(poll)
          return
        }

        const check = result.value

        // 更新检查结果
        this.commit({ check, lastCheckError: '' })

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

            this.commit({ dialogStatus: 'cancelled', ticket: null })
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
                this.commit({ dialogStatus: 'idle' })
              }
            }, this.config.errorAutoCloseDelay)
            break

          case 'Expired':
            this.stopPolling()
            this.commit({ dialogStatus: 'expired', ticket: null })
            this.clearPersistedState()

            // 显示过期状态后自动关闭
            setTimeout(() => {
              if (this.dialogStatus === 'expired') {
                this.commit({ dialogStatus: 'idle' })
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

    this.commit({ nextCheckAt: Date.now() + this.config.pollInterval }, false)
    this.pollingTimer = setTimeout(() => {
      pollFn()
    }, this.config.pollInterval)
  }

  /**
   * 开始登录流程
   */
  @debounce(100)
  async start(): Promise<string | null> {
    await this.init()

    // 防止重复启动
    if (this.dialogStatus !== 'idle') {
      console.warn('Login already in progress')
      return null
    }

    this.commit({
      dialogStatus: 'opening',
      errorMessage: '',
      pollCount: 0,
      lastCheckedAt: null,
      nextCheckAt: null,
      lastCheckError: '',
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

      // 登录页地址由申请票据接口下发，宿主应用不再自行拼接路径与域名
      const signinUrl = (ticket.signinUrl ?? '').trim()
      if (!signinUrl) {
        this.setError('Signin ticket did not include a sign-in URL')
        return null
      }
      try {
        new URL(signinUrl)
      } catch {
        this.setError('Signin ticket returned an invalid sign-in URL')
        return null
      }

      this.commit({ check: null, ticket: { ...ticket, signinUrl }, dialogStatus: 'waiting' })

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
    this.commit({ dialogStatus: 'idle', errorMessage: '' })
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
    this.commit({ ticket: null, check: null, dialogStatus: 'idle', errorMessage: '' })
  }

  /**
   * 初始化服务：恢复持久化状态后开始对外可用
   */
  public async init(): Promise<void> {
    if (this.state.ready) return

    // 恢复持久化状态（恢复过程中不重复写回）
    this.restoreState()

    this.commit({ ready: true }, false)
  }

  /**
   * 清理资源
   */
  private cleanup() {
    this.stopPolling()
    this.clearPersistedState()
    this.commit({ ...INITIAL_STATE, ready: this.state.ready }, false)
  }

  /** 清空票据与弹窗状态，但保留服务可用性 */
  public reset(): void {
    this.cleanup()
  }

  /**
   * 销毁服务：先同步清理（清持久化状态 / 停轮询 / 复位状态），再释放订阅
   */
  public override dispose(): void {
    this.cleanup()
    super.dispose()
  }
}
