import type { ComponentProps, ReactNode } from 'react'
import { Bar, BarChart, Cell, XAxis, YAxis } from 'recharts'

import {
  ChartContainer,
  ChartEmpty,
  ChartGrid,
  ChartProvider,
  ChartTooltip,
  ChartTooltipContent,
  chartAxisTick,
  type ChartConfig,
} from '../../ui/chart.js'
import { mergeClassNames } from '../../utils/merge-class-names/index.js'
import { SurfaceCard } from '../surface-card/index.js'

export type ThresholdBarTone = 'success' | 'warning' | 'danger' | 'empty'

const THRESHOLD_BAR_CHART_COLORS: Readonly<Record<ThresholdBarTone, string>> = {
  success: 'var(--success)',
  warning: 'var(--warning)',
  danger: 'var(--danger)',
  empty: 'var(--cf-line-overlay-strong)',
}

export interface ThresholdBarChartTooltipRow {
  readonly label: ReactNode
  readonly value: ReactNode
}

export interface ThresholdBarChartDatum {
  readonly key: string
  readonly axisLabel: string
  readonly tooltipLabel: string
  readonly value: number | null
  readonly tone: ThresholdBarTone
  /** 自定义 tooltip 明细；省略时展示 valueLabel 与格式化后的主值 */
  readonly tooltipRows?: readonly ThresholdBarChartTooltipRow[]
}

export interface ThresholdBarChartLegendItem {
  readonly tone: ThresholdBarTone
  readonly range?: ReactNode
  readonly label: ReactNode
}

export type ThresholdBarChartDomain = readonly [number, number]

export interface ThresholdBarChartProps extends Omit<ComponentProps<'section'>, 'title'> {
  readonly title: ReactNode
  readonly description?: ReactNode
  readonly descriptionTitle?: string
  readonly actions?: ReactNode
  readonly footerLabel?: ReactNode
  readonly footerTitle?: string
  readonly data: readonly ThresholdBarChartDatum[]
  readonly legend?: readonly ThresholdBarChartLegendItem[]
  readonly valueLabel?: ReactNode
  readonly valueFormatter?: (value: number | null) => ReactNode
  readonly domain?:
    | ThresholdBarChartDomain
    | ((values: readonly number[]) => ThresholdBarChartDomain)
  readonly yTickFormatter?: (value: number) => string
  readonly colors?: Partial<Readonly<Record<ThresholdBarTone, string>>>
  readonly height?: number
  readonly maxBarSize?: number
  readonly emptyLabel: ReactNode
  readonly ariaLabel: string
  readonly bodyClassName?: string
}

interface TooltipValueProps {
  readonly label: ReactNode
  readonly value: ReactNode
}

function TooltipValue(props: TooltipValueProps) {
  return (
    <div className="flex items-center justify-between gap-4">
      <dt className="text-muted-foreground">{props.label}</dt>
      <dd className="font-mono font-medium text-foreground tabular-nums">{props.value}</dd>
    </div>
  )
}

function resolveDomain(data: readonly ThresholdBarChartDatum[], domain: ThresholdBarChartProps['domain']): ThresholdBarChartDomain {
  const values = data
    .map((item) => item.value)
    .filter((value): value is number => value !== null && Number.isFinite(value))
  if (typeof domain === 'function') return domain(values)
  if (domain !== undefined) return domain
  return [0, Math.max(1, ...values)]
}

/**
 * 按阈值语气着色的时间桶柱状图。
 *
 * 公共层只负责柱形、灰色空值、tooltip 与图例布局。阈值计算、成功失败统计和
 * 业务文案全部由调用方映射到 data / legend / tooltipRows。
 */
export function ThresholdBarChart(props: ThresholdBarChartProps) {
  const {
    title,
    description,
    descriptionTitle,
    actions,
    footerLabel,
    footerTitle,
    data,
    legend,
    valueLabel,
    valueFormatter,
    domain,
    yTickFormatter = (value: number) => String(value),
    colors: colorOverrides,
    height = 156,
    maxBarSize = 40,
    emptyLabel,
    ariaLabel,
    bodyClassName,
    className,
    ...rest
  } = props
  const colors = { ...THRESHOLD_BAR_CHART_COLORS, ...colorOverrides }
  const resolvedDomain = resolveDomain(data, domain)
  const chartData = data.map((item) => ({
    ...item,
    chartValue: item.value ?? resolvedDomain[1],
  }))
  const chartConfig = {
    chartValue: {
      label: valueLabel ?? title,
      color: colors.success,
    },
  } satisfies ChartConfig
  const descriptionNode = description === undefined
    ? undefined
    : descriptionTitle === undefined
      ? description
      : <span title={descriptionTitle}>{description}</span>

  return (
    <SurfaceCard
      title={title}
      description={descriptionNode}
      actions={actions}
      bodyClassName={mergeClassNames('p-4', bodyClassName)}
      className={className}
      data-slot="threshold-bar-chart"
      {...rest}
    >
      {chartData.length === 0 ? (
        <ChartEmpty label={emptyLabel} style={{ height }} />
      ) : (
        <>
          <ChartProvider config={chartConfig}>
            <ChartContainer
              config={chartConfig}
              className="aspect-auto w-full overflow-visible"
              style={{ height }}
              role="img"
              aria-label={ariaLabel}
            >
              <BarChart data={chartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <ChartGrid vertical={false} />
                <XAxis
                  dataKey="key"
                  tick={chartAxisTick}
                  tickFormatter={(value: string) => (
                    chartData.find((point) => point.key === value)?.axisLabel ?? value
                  )}
                  tickLine={false}
                  axisLine={false}
                  tickMargin={9}
                  minTickGap={36}
                  padding={{ left: 4, right: 4 }}
                />
                <YAxis
                  domain={[...resolvedDomain]}
                  tick={chartAxisTick}
                  tickLine={false}
                  axisLine={false}
                  tickCount={5}
                  width={42}
                  tickFormatter={yTickFormatter}
                />
                <ChartTooltip
                  allowEscapeViewBox={{ x: false, y: false }}
                  offset={14}
                  wrapperStyle={{ zIndex: 60, pointerEvents: 'none' }}
                  cursor={{ fill: 'var(--cf-surface-hover)' }}
                  content={(
                    <ChartTooltipContent
                      indicator="line"
                      labelFormatter={(value) => (
                        chartData.find((point) => point.key === String(value))?.tooltipLabel
                        ?? String(value)
                      )}
                      formatter={(_value, _name, item) => {
                        const point = (item as {
                          payload?: ThresholdBarChartDatum
                        }).payload
                        if (point === undefined) return null
                        const rows = point.tooltipRows ?? (
                          valueLabel === undefined
                            ? []
                            : [{
                                label: valueLabel,
                                value: valueFormatter === undefined
                                  ? point.value ?? '—'
                                  : valueFormatter(point.value),
                              }]
                        )
                        return (
                          <div className="grid min-w-40 gap-1.5">
                            <div className="font-medium text-foreground">
                              {point.tooltipLabel}
                            </div>
                            {rows.length > 0 && (
                              <dl className="grid gap-1">
                                {rows.map((row, index) => (
                                  <TooltipValue
                                    key={index}
                                    label={row.label}
                                    value={row.value}
                                  />
                                ))}
                              </dl>
                            )}
                          </div>
                        )
                      }}
                    />
                  )}
                />
                <Bar
                  dataKey="chartValue"
                  name="threshold"
                  radius={[3, 3, 0, 0]}
                  maxBarSize={maxBarSize}
                  isAnimationActive={false}
                >
                  {chartData.map((point) => (
                    <Cell
                      key={point.key}
                      fill={colors[point.tone]}
                      fillOpacity={point.tone === 'empty' ? 0.72 : 0.9}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ChartContainer>
          </ChartProvider>
          {(legend !== undefined && legend.length > 0) || footerLabel !== undefined ? (
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-(--cf-line) pt-2.5 text-ui-2xs text-muted-foreground">
              {legend?.map((item, index) => (
                <span key={`${item.tone}-${index}`} className="inline-flex items-center gap-1.5">
                  <span
                    className="size-2 rounded-(--radius-ui-2xs)"
                    style={{ backgroundColor: colors[item.tone] }}
                    aria-hidden="true"
                  />
                  {item.range !== undefined && <span>{item.range}</span>}
                  <span>{item.label}</span>
                </span>
              ))}
              {footerLabel !== undefined && (
                <span
                  className="min-w-0 truncate sm:ml-auto"
                  title={footerTitle}
                >
                  {footerLabel}
                </span>
              )}
            </div>
          ) : null}
        </>
      )}
    </SurfaceCard>
  )
}
