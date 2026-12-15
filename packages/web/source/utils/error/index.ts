/**
 * 从 unknown 错误中提取可展示文本。
 *
 * 页面 catch 到的错误类型并不固定：业务 Error、接口 Error、字符串或普通对象都可能出现。
 * 调用方只需要稳定拿到可读文案，不再各自重复 `instanceof Error` 判断。
 */
export function getErrorMessage(error: unknown, fallback = 'Unknown error'): string {
  if (error instanceof Error) {
    return error.message.trim() === '' ? fallback : error.message
  }
  if (typeof error === 'string') {
    return error.trim() === '' ? fallback : error
  }
  if (error === null || error === undefined) {
    return fallback
  }
  const message = String(error)
  return message.trim() === '' ? fallback : message
}
