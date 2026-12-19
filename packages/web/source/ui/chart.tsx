import * as React from 'react'
import { useCallback, useContext, useId, useMemo, useState } from 'react'
import * as RechartsPrimitive from 'recharts'

import { mergeClassNames } from '../utils/merge-class-names/index.js'

type ChartContainerParams = {
  config: ChartConfig
  children: React.ComponentProps<typeof RechartsPrimitive.ResponsiveContainer>['children']
}

type ChartContainerProps = Omit<React.ComponentProps<'div'>, keyof ChartContainerParams> & ChartContainerParams

/** Recharts 传给 tooltip/legend 的载荷项（仅声明本组件实际读取的字段） */
type ChartPayloadItem = {
  dataKey?: string | number
  name?: string | number
  type?: string
  value?: number | string
  color?: string
  payload?: { fill?: string }
}

type ChartLegendContentParams = {
  className?: string
  hideIcon?: boolean
  payload?: ChartPayloadItem[]
  verticalAlign?: 'top' | 'bottom'
  nameKey?: string
  /** 显式声明全部图例项；用于让已隐藏系列仍保留在图例中并可重新开启 */
  series?: readonly ChartLegendSeries[]
  /** 与 series 配合使用的隐藏项集合 */
  hiddenKeys?: ReadonlySet<string>
  /** 提供后图例切换为可交互按钮 */
  onToggle?: (key: string) => void
}

type ChartLegendContentProps = Omit<React.ComponentProps<'div'>, keyof ChartLegendContentParams> & ChartLegendContentParams

type ChartTooltipContentParams = {
  active?: boolean
  payload?: ChartPayloadItem[]
  className?: string
  indicator?: 'line' | 'dot' | 'dashed'
  hideLabel?: boolean
  hideIndicator?: boolean
  label?: string | number
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- 这些是 recharts 透传给消费者的回调；参数类型若收窄为具体类型会拒绝消费者传入的更窄回调
  labelFormatter?: (value: any, payload: any[]) => React.ReactNode
  labelClassName?: string
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- 同上：recharts Formatter 的透传签名，固定为宽松类型以兼容消费方回调
  formatter?: (value: any, name: string | number, item: any, index: number, payload: any) => React.ReactNode
  color?: string
  nameKey?: string
  labelKey?: string
}

type ChartTooltipContentProps = Omit<React.ComponentProps<'div'>, keyof ChartTooltipContentParams> & ChartTooltipContentParams

type ChartStyleParams = { id: string; config: ChartConfig }

// Format: { THEME_NAME: CSS_SELECTOR }
const THEMES = { light: '', dark: '.dark' } as const

/** 统一 Cartesian 图表刻度样式，避免各页面维护不同的坐标轴颜色与字号 */
export const chartAxisTick = {
  fontSize: 'var(--type-ui-min)',
  fill: 'var(--cf-ink-muted)',
} as const

type ChartGridProps = React.ComponentProps<typeof RechartsPrimitive.CartesianGrid>

/** 统一图表横向虚线网格；调用方仍可覆盖任意 Recharts 参数 */
function ChartGrid(props: ChartGridProps) {
  const {
    vertical = false,
    stroke = 'var(--cf-line)',
    strokeDasharray = '2 6',
    ...rest
  } = props

  return (
    <RechartsPrimitive.CartesianGrid
      vertical={vertical}
      stroke={stroke}
      strokeDasharray={strokeDasharray}
      {...rest}
    />
  )
}

export interface ChartEmptyProps extends Omit<React.ComponentProps<'div'>, 'children'> {
  readonly label: React.ReactNode
}

/** 图表暂无数据时的统一占位，默认高度与常见折线卡片一致 */
function ChartEmpty(props: ChartEmptyProps) {
  const { label, className, ...rest } = props
  return (
    <div
      data-slot="chart-empty"
      className={mergeClassNames(
        'flex h-[248px] items-center justify-center text-ui-sm text-muted-foreground',
        className,
      )}
      {...rest}
    >
      {label}
    </div>
  )
}

export interface ChartSeriesVisibility {
  readonly hiddenKeys: ReadonlySet<string>
  isVisible(key: string): boolean
  toggle(key: string): void
  show(key: string): void
  hide(key: string): void
  reset(): void
}

/**
 * 折线 / 面积图的可切换系列状态。
 *
 * 隐藏项是集合而不是从配置里删除，因此公共图例仍能保留已隐藏系列并重新打开。
 */
export function useChartSeriesVisibility(
  initialHiddenKeys: Iterable<string> = [],
): ChartSeriesVisibility {
  const [hiddenKeys, setHiddenKeys] = useState<ReadonlySet<string>>(
    () => new Set(initialHiddenKeys),
  )

  const toggle = useCallback((key: string) => {
    setHiddenKeys((current) => {
      const next = new Set(current)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }, [])

  const show = useCallback((key: string) => {
    setHiddenKeys((current) => {
      if (!current.has(key)) return current
      const next = new Set(current)
      next.delete(key)
      return next
    })
  }, [])

  const hide = useCallback((key: string) => {
    setHiddenKeys((current) => {
      if (current.has(key)) return current
      const next = new Set(current)
      next.add(key)
      return next
    })
  }, [])

  const reset = useCallback(() => {
    setHiddenKeys(new Set())
  }, [])

  const isVisible = useCallback((key: string) => !hiddenKeys.has(key), [hiddenKeys])

  return useMemo(() => ({
    hiddenKeys,
    isVisible,
    toggle,
    show,
    hide,
    reset,
  }), [hiddenKeys, hide, isVisible, reset, show, toggle])
}

export type ChartValue = number | string

export type ChartConfigItem = {
  label?: React.ReactNode
  icon?: React.ComponentType
  /** 在默认 tooltip 中追加单位，例如 ms、req/s、% */
  unit?: string
  /** 数值固定小数位；不声明时保留原始精度 */
  fractionDigits?: number
  /** 覆盖 tooltip 数值展示；label 仍由公共 tooltip 统一渲染 */
  valueFormatter?: (value: ChartValue) => React.ReactNode
} & (
  | { color?: string; theme?: never }
  | { color?: never; theme: Record<keyof typeof THEMES, string> }
)

export type ChartConfig = Record<string, ChartConfigItem>

export type ChartLegendSeries = {
  key: string
  label?: React.ReactNode
  color?: string
  icon?: React.ComponentType
}

type ChartContextProps = {
  config: ChartConfig
}

type ChartProviderParams = {
  config: ChartConfig
  children: React.ReactNode
}

const ChartContext = React.createContext<ChartContextProps | null>(null)

function useChart() {
  const context = useContext(ChartContext)

  if (!context) {
    throw new Error('useChart must be used within a <ChartContainer />')
  }

  return context
}

function ChartProvider(params: ChartProviderParams) {
  const { config, children } = params
  return <ChartContext.Provider value={{ config }}>{children}</ChartContext.Provider>
}

function ChartContainer(params: ChartContainerProps) {
  const { id, className, children, config, ...props } = params
  const uniqueId = useId()
  const chartId = `chart-${id || uniqueId.replace(/:/g, '')}`

  return (
    <ChartProvider config={config}>
      <div
        data-slot="chart"
        data-chart={chartId}
        className={mergeClassNames(
          "[&_.recharts-cartesian-axis-tick_text]:fill-muted-foreground [&_.recharts-cartesian-grid_line[stroke='#ccc']]:stroke-border/50 [&_.recharts-curve.recharts-tooltip-cursor]:stroke-border [&_.recharts-polar-grid_[stroke='#ccc']]:stroke-border [&_.recharts-radial-bar-background-sector]:fill-muted [&_.recharts-rectangle.recharts-tooltip-cursor]:fill-muted [&_.recharts-reference-line_[stroke='#ccc']]:stroke-border flex aspect-video justify-center text-xs [&_.recharts-dot[stroke='#fff']]:stroke-transparent [&_.recharts-layer]:outline-hidden [&_.recharts-sector]:outline-hidden [&_.recharts-sector[stroke='#fff']]:stroke-transparent [&_.recharts-surface]:outline-hidden",
          className,
        )}
        {...props}
      >
        <ChartStyle id={chartId} config={config} />
        <RechartsPrimitive.ResponsiveContainer>{children}</RechartsPrimitive.ResponsiveContainer>
      </div>
    </ChartProvider>
  )
}

const ChartStyle = ({ id, config }: ChartStyleParams) => {
  const colorConfig = Object.entries(config).filter(([, config]) => config.theme || config.color)

  if (!colorConfig.length) {
    return null
  }

  return (
    <style
      dangerouslySetInnerHTML={{
        __html: Object.entries(THEMES)
          .map(
            ([theme, prefix]) => `
${prefix} [data-chart=${id}] {
${colorConfig
  .map(([key, itemConfig]) => {
    const color = itemConfig.theme?.[theme as keyof typeof itemConfig.theme] || itemConfig.color
    return color ? `  --color-${key}: ${color};` : null
  })
  .join('\n')}
}
`,
          )
          .join('\n'),
      }}
    />
  )
}

const ChartTooltip = RechartsPrimitive.Tooltip

function formatChartValue(value: ChartValue, itemConfig: ChartConfigItem | undefined): React.ReactNode {
  if (itemConfig?.valueFormatter) {
    return itemConfig.valueFormatter(value)
  }

  const formatted = typeof value === 'number'
    ? value.toLocaleString(undefined, itemConfig?.fractionDigits === undefined
      ? undefined
      : {
          minimumFractionDigits: itemConfig.fractionDigits,
          maximumFractionDigits: itemConfig.fractionDigits,
        })
    : value

  if (!itemConfig?.unit) {
    return formatted
  }

  return `${formatted}${itemConfig.unit === '%' ? '' : ' '}${itemConfig.unit}`
}

function ChartTooltipContent(params: ChartTooltipContentProps) {
  const {
    active,
    payload,
    className,
    indicator = 'dot',
    hideLabel = false,
    hideIndicator = false,
    label,
    labelFormatter,
    labelClassName,
    formatter,
    color,
    nameKey,
    labelKey,
  } = params
  const { config } = useChart()

  const tooltipLabel = useMemo(() => {
    if (hideLabel || !payload?.length) {
      return null
    }

    const [item] = payload
    const key = `${labelKey || item?.dataKey || item?.name || 'value'}`
    const itemConfig = getPayloadConfigFromPayload(config, item, key)
    const value = !labelKey && typeof label === 'string' ? config[label as keyof typeof config]?.label || label : itemConfig?.label

    if (labelFormatter) {
      return <div className={mergeClassNames('font-medium', labelClassName)}>{labelFormatter(value, payload)}</div>
    }

    if (!value) {
      return null
    }

    return <div className={mergeClassNames('font-medium', labelClassName)}>{value}</div>
  }, [label, labelFormatter, payload, hideLabel, labelClassName, config, labelKey])

  if (!active || !payload?.length) {
    return null
  }

  const nestLabel = payload.length === 1 && indicator !== 'dot'

  return (
    <div className={mergeClassNames('border-border/50 bg-background gap-1.5 rounded-(--radius-ui-md) border px-2.5 py-1.5 text-ui-xs shadow-(--shadow-overlay) grid min-w-[11rem] items-start', className)}>
      {!nestLabel ? tooltipLabel : null}
      <div className="grid gap-1.5">
        {payload
          .filter((item) => item.type !== 'none')
          .map((item, index) => {
            const key = `${nameKey || item.name || item.dataKey || 'value'}`
            const itemConfig = getPayloadConfigFromPayload(config, item, key)
            const indicatorColor = color || item.payload?.fill || item.color

            return (
              <div
                key={item.dataKey}
                className={mergeClassNames(
                  '[&>svg]:text-muted-foreground flex w-full flex-wrap items-stretch gap-2 [&>svg]:h-2.5 [&>svg]:w-2.5',
                  indicator === 'dot' && 'items-center',
                )}
              >
                {formatter && item?.value !== undefined && item.name ? (
                  formatter(item.value, item.name, item, index, item.payload)
                ) : (
                  <>
                    {itemConfig?.icon ? (
                      <itemConfig.icon />
                    ) : (
                      !hideIndicator && (
                        <div
                          className={mergeClassNames(
                            'shrink-0 rounded-(--radius-ui-2xs) border-(--color-border) bg-(--color-bg)',
                            {
                              'h-2.5 w-2.5': indicator === 'dot',
                              'w-1': indicator === 'line',
                              'w-0 border-[1.5px] border-dashed bg-transparent': indicator === 'dashed',
                              'my-0.5': nestLabel && indicator === 'dashed',
                            },
                          )}
                          style={
                            {
                              '--color-bg': indicatorColor,
                              '--color-border': indicatorColor,
                            } as React.CSSProperties
                          }
                        />
                      )
                    )}
                    <div className={mergeClassNames('flex flex-1 justify-between gap-4 leading-none', nestLabel ? 'items-end' : 'items-center')}>
                      <div className="grid min-w-0 gap-1.5">
                        {nestLabel ? tooltipLabel : null}
                        <span className="text-muted-foreground whitespace-nowrap">{itemConfig?.label || item.name}</span>
                      </div>
                      {item.value !== undefined && item.value !== null && (
                        <span className="text-foreground font-mono font-medium whitespace-nowrap tabular-nums">
                          {formatChartValue(item.value, itemConfig)}
                        </span>
                      )}
                    </div>
                  </>
                )}
              </div>
            )
          })}
      </div>
    </div>
  )
}

const ChartLegend = RechartsPrimitive.Legend

function ChartLegendContent(params: ChartLegendContentProps) {
  const {
    className,
    hideIcon = false,
    payload,
    verticalAlign = 'bottom',
    nameKey,
    series,
    hiddenKeys,
    onToggle,
  } = params
  const { config } = useChart()

  if (!payload?.length && !series?.length) {
    return null
  }

  const items: readonly ChartLegendSeries[] = series ?? (payload ?? [])
    .filter((item) => item.type !== 'none')
    .map((item) => ({
      key: `${nameKey || item.dataKey || 'value'}`,
      label: undefined,
      color: item.color,
    }))

  return (
    <div
      role={onToggle ? 'group' : undefined}
      aria-label={onToggle ? '切换图表数据系列' : undefined}
      className={mergeClassNames(
        'flex flex-wrap items-center gap-x-4 gap-y-1 text-ui-2xs text-muted-foreground',
        !onToggle && 'justify-center',
        verticalAlign === 'top' ? 'pb-2' : 'pt-3',
        className,
      )}
    >
      {items.map((item) => {
        const key = item.key
        const itemConfig = getPayloadConfigFromPayload(config, item, key)
        const label = item.label ?? itemConfig?.label ?? key
        const color = item.color ?? itemConfig?.color
        const Icon = item.icon ?? itemConfig?.icon
        const visible = !hiddenKeys?.has(key)
        const content = (
          <>
            {Icon && !hideIcon ? (
              <Icon />
            ) : (
              <span
                aria-hidden="true"
                className="size-1.5 shrink-0 rounded-full"
                style={{
                  backgroundColor: visible ? color : 'var(--cf-line-strong)',
                }}
              />
            )}
            <span className={visible ? undefined : 'line-through decoration-1'}>{label}</span>
          </>
        )

        if (onToggle) {
          return (
            <button
              key={key}
              type="button"
              aria-pressed={visible}
              aria-label={`${visible ? '隐藏' : '显示'}${String(label)}`}
              title={`${visible ? '隐藏' : '显示'}${String(label)}`}
              onClick={() => onToggle(key)}
              className={mergeClassNames(
                '[&>svg]:h-3 [&>svg]:w-3 inline-flex cursor-pointer items-center gap-1.5 rounded-(--radius-ui-2xs) py-0.5 outline-none transition-opacity duration-(--motion-fast) hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40',
                visible ? 'opacity-100' : 'opacity-40',
              )}
            >
              {content}
            </button>
          )
        }

        return (
          <div
            key={key}
            className="[&>svg]:h-3 [&>svg]:w-3 [&>svg]:text-muted-foreground flex items-center gap-1.5"
          >
            {content}
          </div>
        )
      })}
    </div>
  )
}

function getPayloadConfigFromPayload(config: ChartConfig, payload: unknown, key: string) {
  if (typeof payload !== 'object' || payload === null) {
    return undefined
  }

  const payloadPayload =
    'payload' in payload && typeof payload.payload === 'object' && payload.payload !== null ? payload.payload : undefined

  let configLabelKey: string = key

  if (key in payload && typeof payload[key as keyof typeof payload] === 'string') {
    configLabelKey = payload[key as keyof typeof payload] as string
  } else if (payloadPayload && key in payloadPayload && typeof payloadPayload[key as keyof typeof payloadPayload] === 'string') {
    configLabelKey = payloadPayload[key as keyof typeof payloadPayload] as string
  }

  return configLabelKey in config ? config[configLabelKey] : config[key as keyof typeof config]
}

export {
  ChartContainer,
  ChartEmpty,
  ChartGrid,
  ChartProvider,
  ChartTooltip,
  ChartTooltipContent,
  ChartLegend,
  ChartLegendContent,
  ChartStyle,
}
