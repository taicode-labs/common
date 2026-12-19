import type { ComponentType, ReactNode } from 'react'

import { mergeClassNames } from '../../utils/merge-class-names/index.js'
import { SurfaceCard } from '../surface-card/index.js'

export interface MetricBandDetail {
  readonly label: ReactNode
  readonly value: ReactNode
  readonly title?: string
}

export type MetricBandTone = 'default' | 'success' | 'warning' | 'danger'

export interface MetricBandItem {
  readonly key: string
  readonly label: ReactNode
  readonly value: ReactNode
  readonly title?: string
  readonly accent?: string
  readonly tone?: MetricBandTone
  readonly icon?: ComponentType<{ className?: string }>
  readonly details?: readonly MetricBandDetail[]
}

export interface MetricBandProps {
  readonly items: readonly MetricBandItem[]
  readonly className?: string
}

function accessibleTitle(label: ReactNode, value: ReactNode, explicit: string | undefined): string | undefined {
  if (explicit !== undefined) return explicit
  const labelText = typeof label === 'string' || typeof label === 'number'
    ? String(label)
    : undefined
  const valueText = typeof value === 'string' || typeof value === 'number'
    ? String(value)
    : undefined
  return labelText !== undefined && valueText !== undefined
    ? `${labelText} ${valueText}`
    : undefined
}

function detailColumns(count: number): string {
  if (count === 3) {
    return 'grid-cols-[minmax(60px,0.72fr)_minmax(136px,1.45fr)_minmax(72px,0.8fr)]'
  }
  if (count === 2) return 'grid-cols-2'
  return 'grid-cols-1'
}

function valueToneClass(item: MetricBandItem): string {
  switch (item.tone) {
    case 'success':
      return 'text-success'
    case 'warning':
      return 'text-warning'
    case 'danger':
      return 'text-destructive'
    default:
      return 'text-foreground'
  }
}

function bandColumns(count: number): string {
  if (count >= 4) return '@4xl:grid-cols-2 @7xl:grid-cols-4'
  if (count === 3) return '@4xl:grid-cols-3'
  if (count === 2) return '@2xl:grid-cols-2'
  return ''
}

/**
 * 强调型指标带：每个指标是一张独立表面，主值用于扫读，底部补充 1–4 个口径值。
 *
 * 与 StatGroup 的定位不同：StatGroup 是嵌在内容里的轻量读数，MetricBand 用于
 * 页面顶部或报告摘要等需要更强层级与独立指标边界的场景。
 */
export function MetricBand(props: MetricBandProps) {
  return (
    <div className={mergeClassNames('@container', props.className)}>
      <div className={mergeClassNames('grid gap-3', bandColumns(props.items.length))}>
        {props.items.map((item) => {
          const Icon = item.icon
          const accent = item.accent ?? 'var(--primary)'
          const details = item.details ?? []
          return (
            <SurfaceCard key={item.key} bare className="overflow-hidden">
              <div className="flex min-w-0 items-center justify-between gap-3 px-4 py-3">
                <span className="flex min-w-0 items-center gap-2">
                  {Icon !== undefined && (
                    <span
                      className="grid size-7 shrink-0 place-items-center rounded-(--radius-ui-sm)"
                      style={{
                        color: accent,
                        backgroundColor: `color-mix(in srgb, ${accent} 12%, transparent)`,
                      }}
                    >
                      <Icon className="size-3.5" />
                    </span>
                  )}
                  <span className="min-w-0 truncate text-ui-xs font-medium text-foreground">
                    {item.label}
                  </span>
                </span>
                <span
                  className={mergeClassNames(
                    'shrink-0 font-mono text-ui-xl font-semibold tabular-nums',
                    valueToneClass(item),
                  )}
                  title={accessibleTitle(item.label, item.value, item.title)}
                >
                  {item.value}
                </span>
              </div>
              {details.length > 0 && (
                <dl
                  className={mergeClassNames(
                    'grid min-w-0 divide-x divide-(--cf-line) border-t border-(--cf-line) bg-(--cf-surface-recessed)/45',
                    detailColumns(details.length),
                  )}
                >
                  {details.map((detail, index) => {
                    const title = accessibleTitle(detail.label, detail.value, detail.title)
                    return (
                      <div key={index} className="min-w-0 px-4 py-2">
                        <dt
                          className="truncate text-ui-2xs text-muted-foreground"
                          title={title}
                        >
                          {detail.label}
                        </dt>
                        <dd
                          className="mt-0.5 truncate font-mono text-ui-2xs font-medium text-foreground tabular-nums"
                          title={title}
                        >
                          {detail.value}
                        </dd>
                      </div>
                    )
                  })}
                </dl>
              )}
            </SurfaceCard>
          )
        })}
      </div>
    </div>
  )
}
