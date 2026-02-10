/**
 * Avatar 工具函数
 * 用于生成用户头像 URL
 */

/**
 * 使用原生 Web Crypto API 生成 SHA-256 哈希
 * @param input 输入字符串
 * @returns SHA-256 哈希值（十六进制字符串）
 */
async function sha256(input: string): Promise<string> {
  // 使用 TextEncoder 将字符串转换为 Uint8Array
  const encoder = new TextEncoder()
  const data = encoder.encode(input)
  
  // 使用 SubtleCrypto API 生成 SHA-256 哈希（浏览器原生支持）
  // Gravatar 支持 SHA-256 (https://docs.gravatar.com/general/hash/)
  const hashBuffer = await crypto.subtle.digest('SHA-256', data)
  
  // 将 ArrayBuffer 转换为十六进制字符串
  const hashArray = Array.from(new Uint8Array(hashBuffer))
  const hashHex = hashArray.map(b => b.toString(16).padStart(2, '0')).join('')
  
  return hashHex
}

/**
 * 生成 Gravatar 头像 URL
 * @param email 用户邮箱
 * @param size 头像大小（像素）
 * @returns Gravatar URL
 */
export async function getGravatarUrl(email: string, size = 80): Promise<string> {
  // 1. 去除邮箱前后空格
  const trimmedEmail = email.trim()
  
  // 2. 转换为小写
  const lowerEmail = trimmedEmail.toLowerCase()
  
  // 3. 生成 SHA-256 哈希
  const hash = await sha256(lowerEmail)
  
  // 4. 构建 Gravatar URL
  // d=mp: 使用 MysteryPerson 作为默认头像（简约风格）
  // s=size: 指定头像大小
  return `https://www.gravatar.com/avatar/${hash}?d=mp&s=${size}`
}

/**
 * 生成用户头像 URL
 * @param user 用户对象
 * @param size 头像大小（像素）
 * @returns 头像 URL（如果有自定义头像返回自定义，否则返回 Gravatar）
 */
export async function getUserAvatarUrl(
  user: { username: string; avatar?: string | null },
  size = 80
): Promise<string> {
  // 如果用户有自定义头像，使用自定义头像
  if (user.avatar) {
    return user.avatar
  }
  
  // 否则使用 Gravatar
  return getGravatarUrl(user.username, size)
}
