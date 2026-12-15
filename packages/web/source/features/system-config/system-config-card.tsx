import { useState } from 'react'
import type { ReactNode } from 'react'
import { PencilIcon } from 'lucide-react'

import { SurfaceCard } from '../../components/surface-card/index.js'
import { useTranslate } from '../../core/builtin/i18n/use-translate.js'
import { Button } from '../../ui/button.js'
import { Switch } from '../../ui/switch.js'
import { formatDateTime } from '@taicode/common-base/datetime'
import { systemConfigMessages } from './messages.js'
import type { ConfigTexts } from './types.js'

export interface SystemConfigCardProps {
  readonly configKey: string
  readonly title: ReactNode
  readonly description?: ReactNode
  readonly icon?: ReactNode
  /** 未传表示不展示状态；传 null 显示 N/A。 */
  readonly enabled?: boolean | null
  /** 传了才显示启停开关；卡片内部负责 pending 态。 */
  readonly onToggle?: (enabled: boolean) => Promise<void> | void
  readonly onToggleError?: (error: unknown) => void
  /** 传了才显示编辑按钮。 */
  readonly onEdit?: () => void
  readonly configured?: boolean
  readonly updatedTime?: string
  readonly texts?: Partial<ConfigTexts>
  readonly className?: string
}

/**
 * 系统配置项的统一卡片。
 *
 * 只呈现配置项身份、启停状态、更新时间和操作入口；配置值细节留在编辑弹窗里。
 */
export function SystemConfigCard(props: SystemConfigCardProps) {
  const {
    configKey,
    title,
    description,
    icon,
    enabled,
    onToggle,
    onToggleError,
    onEdit,
    configured = true,
    updatedTime,
    texts,
    className,
  } = props
  const t = useTranslate(systemConfigMessages)
  const [toggling, setToggling] = useState(false)

  const enabledText = enabled === null || enabled === undefined
    ? t('unavailable')
    : enabled ? t('enabled') : t('disabled')
  const updatedText = configured && updatedTime
    ? t('updatedAt', { time: formatDateTime(updatedTime) })
    : t('notConfigured')

  const handleToggle = async (next: boolean): Promise<void> => {
    if (onToggle === undefined || toggling) return
    setToggling(true)
    try {
      await onToggle(next)
    } catch (cause) {
      onToggleError?.(cause)
    } finally {
      setToggling(false)
    }
  }

  return (
    <SurfaceCard
      className={className}
      title={(
        <span className="inline-flex min-w-0 items-center gap-2 text-foreground">
          {icon === undefined ? null : <span className="shrink-0 text-muted-foreground [&>svg]:size-4" aria-hidden="true">{icon}</span>}
          <span className="truncate">{title}</span>
        </span>
      )}
      description={description}
      actions={enabled === undefined ? undefined : (
        <span className="inline-flex shrink-0 items-center gap-1.5 text-ui-sm">
          {enabled === null ? null : (
            <span
              className="size-1.5 rounded-full"
              style={{ backgroundColor: enabled ? 'var(--success)' : 'var(--cf-line-overlay-strong)' }}
              aria-hidden="true"
            />
          )}
          <span className={enabled === null ? 'text-muted-foreground' : 'text-foreground'}>{enabledText}</span>
        </span>
      )}
    >
      <div className="flex h-full flex-col gap-3">
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-3 gap-y-1.5">
          <dt className="text-ui-sm text-muted-foreground">{texts?.configKey ?? t('configKey')}</dt>
          <dd className="truncate font-mono text-ui-xs text-foreground">{configKey}</dd>
        </dl>
        <div className="mt-auto flex items-center justify-between gap-3 border-t border-border pt-2.5">
          <span className="truncate text-ui-2xs text-muted-foreground">{updatedText}</span>
          <div className="flex shrink-0 items-center gap-3">
            {onToggle === undefined || enabled === null || enabled === undefined ? null : (
              <Switch
                checked={enabled}
                disabled={toggling}
                onCheckedChange={next => void handleToggle(next)}
                aria-label={`${typeof title === 'string' ? title : configKey} ${enabled ? (texts?.disable ?? t('disable')) : (texts?.enable ?? t('enable'))}`}
              />
            )}
            {onEdit === undefined ? null : (
              <Button type="button" variant="outline" size="sm" onClick={onEdit}>
                <PencilIcon />
                {texts?.edit ?? t('edit')}
              </Button>
            )}
          </div>
        </div>
      </div>
    </SurfaceCard>
  )
}
