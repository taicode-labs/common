import type { CatchResult } from '@taicode/common-base'

/**
 * 登录状态
 */
export type SigninStatus = 'Pending' | 'Finished' | 'Expired' | 'Cancelled'

/**
 * 登录票据信息
 */
export interface ApplySigninResult {
  /** 票据 ID */
  ticket: string
  /** 登录页 URL，由申请票据接口直接下发，调用方不得自行拼接 */
  signinUrl: string
  /** 过期时间 */
  expiredTime: string | Date
}

/**
 * 登录状态检查结果
 */
export interface CheckStatusResult {
  /** 当前状态 */
  status: SigninStatus
  /** 认证成功后的令牌（仅在 status 为 Finished 时存在） */
  token?: string
}

/**
 * API 错误类型
 */
export interface SigninApiError {
  /** 错误消息 */
  message: string
  /** 错误代码（可选） */
  code?: string
  /** 原始错误（可选） */
  cause?: unknown
}

/**
 * 登录 API 配置
 * 应用需要实现这些方法来适配自己的认证系统
 */
export interface SigninApi {
  /**
 * 用户取消登录时的回调
 */
  onCancel?: () => Promise<void> | void

  /**
   * 认证成功后的回调
   * @param token 认证令牌
   */
  onSuccess?: (token: string) => Promise<void> | void

  /**
   * 申请跨域认证票据
   * @returns 返回票据信息或错误
   */
  applySignin: () => Promise<CatchResult<ApplySigninResult, SigninApiError>>

  /**
   * 检查票据状态
   * @param ticket 票据 ID
   * @returns 返回票据状态信息或错误
   */
  checkStatus: (ticket: string) => Promise<CatchResult<CheckStatusResult, SigninApiError>>
}
