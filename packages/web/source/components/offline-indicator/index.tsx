import { WifiOffIcon } from 'lucide-react'

import { useTranslate } from '../../core/builtin/i18n/use-translate.js'
import { useOffline } from '../../hooks/use-offline/index.js'

const messages = {
  'zh-CN': { offline: '您当前处于离线状态，部分功能可能无法使用' },
  'en-US': { offline: 'You are offline. Some features may be unavailable.' },
}

/**
 * 离线横幅：浏览器断网时固定在页面顶部提示用户。
 *
 * 在线/离线状态由 `hooks/use-offline` 订阅，组件本身不持有 listener。
 */
export function OfflineIndicator() {
  const isOffline = useOffline()
  const t = useTranslate(messages)

  if (!isOffline) return null

  return (
    <div
      role="status"
      className="fixed top-0 left-0 right-0 z-50 bg-yellow-500 px-4 py-2 text-center text-sm font-medium text-black shadow-lg animate-in fade-in-0 slide-in-from-top-2 duration-(--motion-base) ease-(--ease-standard) motion-reduce:animate-none"
    >
      <div className="flex items-center justify-center gap-2">
        <WifiOffIcon className="size-4 shrink-0" aria-hidden="true" />
        <span>{t('offline')}</span>
      </div>
    </div>
  )
}
