import type { SetupIssue } from '@taicode/common-base'

export type SetupTranslator = (key: string, fallback: string) => string

/**
 * issue.code → 文案。
 *
 * 服务端只回传稳定错误码与参数，翻译放在前端；`translate` 缺省时用中文兜底，
 * 这样任何组合 `SetupTemplate` 的业务页面都不会出现裸 code。
 */
export function describeSetupIssue(issue: SetupIssue, translate?: SetupTranslator): string {
  const t = (key: string, fallback: string): string => translate?.(key, fallback) ?? fallback
  const params = issue.params ?? {}

  switch (issue.code) {
    case 'FIELD_REQUIRED':
      return t('setup.issue.required', '此项为必填')
    case 'FIELD_TOO_SHORT':
      return t('setup.issue.too_short', `至少需要 ${String(params.min ?? '')} 个字符`)
    case 'FIELD_TOO_LONG':
      return t('setup.issue.too_long', `不能超过 ${String(params.max ?? '')} 个字符`)
    case 'FIELD_PATTERN':
      return t('setup.issue.pattern', '格式不正确')
    case 'FIELD_URL_INVALID':
      return t('setup.issue.url', '请填写合法的 http(s) 地址')
    case 'FIELD_NUMBER_INVALID':
      return t('setup.issue.number', '请填写数字')
    case 'FIELD_MIN':
      return t('setup.issue.min', `不能小于 ${String(params.min ?? '')}`)
    case 'FIELD_MAX':
      return t('setup.issue.max', `不能大于 ${String(params.max ?? '')}`)
    case 'FIELD_MISMATCH':
      return t('setup.issue.mismatch', '两次输入不一致')
    case 'URL_SCHEME_INVALID':
      return t('setup.issue.url_scheme', '只支持 http(s) 地址')
    case 'ACCOUNT_UNREACHABLE':
      return t('setup.issue.account_unreachable', '无法连接账号服务，请检查地址与网络')
    case 'ACCOUNT_TIMEOUT':
      return t('setup.issue.account_timeout', '连接账号服务超时')
    case 'ACCOUNT_CREDENTIAL_INVALID':
      return t('setup.issue.account_credential', '凭据无效或已被禁用')
    case 'ACCOUNT_BAD_RESPONSE':
      return t('setup.issue.account_bad_response', `账号服务返回异常（HTTP ${String(params.status ?? '')}）`)
    case 'SERVER_UNREACHABLE':
    case 'SERVER_TIMEOUT':
    case 'SERVER_PROBE_FAILED':
      return t('setup.issue.server_unreachable', '服务地址暂时无法自检，可稍后在系统配置里重试')
    case 'UNKNOWN_CONFIG_KEY':
      return t('setup.issue.unknown_key', `未知的配置项：${String(params.key ?? '')}`)
    case 'FIELD_INVALID':
      return typeof params.message === 'string'
        ? params.message
        : t('setup.issue.invalid', '格式不正确')
    default:
      return issue.hint ?? issue.code
  }
}
