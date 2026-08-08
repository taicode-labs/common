/**
 * Avatar 工具函数
 * 用于生成用户头像 URL
 */

/**
 * 使用原生 Web Crypto API 生成 SHA-256 哈希
 * @param input 输入字符串
 * @returns SHA-256 哈希值（十六进制字符串）
 */
export type GetUserAvatarUrlParams = { username: string; avatar?: string | null }

async function sha256(input: string): Promise<string> {
  const encoder = new TextEncoder()
  const data = encoder.encode(input)
  const hashBuffer = await crypto.subtle.digest('SHA-256', data)

  const hashArray = Array.from(new Uint8Array(hashBuffer))
  return hashArray.map(b => b.toString(16).padStart(2, '0')).join('')
}

/**
 * 生成 Gravatar 头像 URL
 * @param email 用户邮箱
 * @param size 头像大小（像素）
 * @returns Gravatar URL
 */
export async function getGravatarUrl(email: string, size = 80): Promise<string> {
  const trimmedEmail = email.trim()
  const lowerEmail = trimmedEmail.toLowerCase()
  const hash = await sha256(lowerEmail)
  return `https://www.gravatar.com/avatar/${hash}?d=mp&s=${size}`
}

/**
 * 生成用户头像 URL
 * @param user 用户对象
 * @param size 头像大小（像素）
 * @returns 头像 URL（如果有自定义头像返回自定义，否则返回 Gravatar）
 */
export async function getUserAvatarUrl(user: GetUserAvatarUrlParams, size = 80): Promise<string> {
  if (user.avatar) {
    return user.avatar
  }
  return getGravatarUrl(user.username, size)
}
