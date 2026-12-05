import { describe, expect, it } from 'vitest'

import { getReferenceTagToneStyle } from './index.js'

function readTone(key: string): string {
  const style = getReferenceTagToneStyle(key) as unknown as Record<string, string>
  return style['--reference-tone'] ?? ''
}

describe('ReferenceTag 动态配色', () => {
  it('同一个 key 每次生成相同颜色', () => {
    expect(readTone('security.password_changed')).toBe(readTone('security.password_changed'))
  })

  it('不同业务 key 生成可区分的稳定色相', () => {
    const tones = [
      'security.password_changed',
      'support.ticket_replied',
      'billing.payment_failed',
      'infra.deploy_succeeded',
      'analytics.weekly_report',
      'account.profile_updated',
    ].map(readTone)

    expect(new Set(tones).size).toBe(tones.length)
  })

  it('输出可直接交给 CSS 的 oklch 变量', () => {
    expect(readTone('support.ticket_replied')).toMatch(/^oklch\(0\.\d+ 0\.\d+ \d+\)$/)
  })

  it('使用足够鲜明的彩度，避免引用标签发灰', () => {
    const chroma = Number(readTone('support.ticket_replied').split(' ')[1])
    expect(chroma).toBeGreaterThanOrEqual(0.14)
  })
})
