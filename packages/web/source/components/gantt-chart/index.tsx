import { useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'

import { useOptionalI18n } from '../../core/builtin/i18n/index.js'
import { useTranslate } from '../../core/builtin/i18n/use-translate.js'
import { mergeClassNames } from '../../utils/merge-class-names/index.js'
import { SurfaceCardBody, SurfaceCardHeader, SurfaceCardShell } from '../surface-card/index.js'

const DAY = 24 * 60 * 60 * 1000

const messages = {
  'zh-CN': {
    empty: '当前范围内没有可展示的安排',
    today: '今天',
    columns: '安排',
  },
  'en-US': {
    empty: 'No scheduled items in this range',
    today: 'Today',
    columns: 'Items',
  },
}

/** 甘特条的语义色；只表达状态含义，不绑定任何具体业务字段。 */
export type GanttChartTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger'

const TONE_COLORS: Record<GanttChartTone, string> = {
  neutral: 'var(--cf-neutral-400)',
  info: 'var(--cf-info)',
  success: 'var(--cf-success)',
  warning: 'var(--cf-warning)',
  danger: 'var(--cf-danger)',
}

export interface GanttChartItem {
  readonly id: string
  /** 条形与行标题共用的主文案 */
  readonly title: ReactNode
  /** 条形内展示的文案；缺省时回退到 `title`。用于避免与左侧标题重复 */
  readonly barLabel?: ReactNode
  /** 生效起点；整条都落在范围外时会被裁剪到边界 */
  readonly start: Date
  /** 生效终点；不传视为「持续到时间轴末端」 */
  readonly end?: Date | null
  readonly tone?: GanttChartTone
  /** 行标题下方的小字，例如状态或内容类型 */
  readonly status?: ReactNode
  /** 条形右侧的补充信息，宽度不足时自动隐藏 */
  readonly meta?: ReactNode
  readonly disabled?: boolean
  /** 原生 title 提示；缺省时使用纯文本标题 */
  readonly tooltip?: string
}

export interface GanttChartGroup {
  readonly id: string
  readonly title: ReactNode
  readonly description?: ReactNode
  readonly items: readonly GanttChartItem[]
}

export interface GanttChartProps {
  readonly groups: readonly GanttChartGroup[]
  /** 时间轴范围；按自然日裁剪，结束日期当天包含在内 */
  readonly range: { readonly start: Date; readonly end: Date }
  /** 覆盖「今天」标记；默认取当前时间 */
  readonly now?: Date
  readonly onItemClick?: (item: GanttChartItem, group: GanttChartGroup) => void
  readonly onGroupClick?: (group: GanttChartGroup) => void
  /** 单日列宽，默认 44px */
  readonly dayWidth?: number
  /** 左侧标题列宽，默认 224px */
  readonly labelWidth?: number
  /** 滚动视口最大高度；用于长列表内部纵向滚动并保持表头吸顶 */
  readonly maxHeight?: number | string
  readonly className?: string
  /** 固定在滚动区域下方的页脚，可配合 DataTableSummary 展示统计信息 */
  readonly footer?: ReactNode
  /** 空数据占位；不传时使用组件内置文案 */
  readonly empty?: ReactNode
  readonly ariaLabel?: string
}

function getStartOfDay(value: Date | number): number {
  const date = new Date(value)
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

function isWeekend(date: Date): boolean {
  const day = date.getDay()
  return day === 0 || day === 6
}

function formatMonthLabel(date: Date): string {
  return `${date.getFullYear()}/${date.getMonth() + 1}`
}

interface DayColumn {
  readonly time: number
  readonly date: Date
  readonly weekend: boolean
  readonly today: boolean
}

interface MonthSegment {
  readonly key: string
  readonly label: string
  readonly span: number
}

function buildMonthSegments(days: readonly DayColumn[]): MonthSegment[] {
  const segments: MonthSegment[] = []
  days.forEach((day) => {
    const last = segments[segments.length - 1]
    const key = `${day.date.getFullYear()}-${day.date.getMonth()}`
    if (last && last.key === key) {
      segments[segments.length - 1] = { ...last, span: last.span + 1 }
      return
    }
    segments.push({ key, label: formatMonthLabel(day.date), span: 1 })
  })
  return segments
}

/**
 * 通用甘特图 / 时间轴排期组件。
 *
 * 只负责时间轴、分组、条形定位与交互，不绑定任何业务模型：
 * - 左侧标题列在横向滚动时吸附，顶部时间轴在纵向滚动时吸顶，两者等高对齐；
 * - 条形内文案在横向滚动时吸附到固定列右侧，长排期也能始终读到价格 / 状态；
 * - 支持月份 + 日期两层表头、周末底色、今天标记；
 * - 语义色只用于状态圆点，条形保持中性表面以突出排期内容；
 * - 跨范围的任务会被裁剪到时间轴边界。
 *
 * 业务侧（例如公告投放排期）只负责把数据映射成 `groups[].items[]`。
 */
export function GanttChart(props: GanttChartProps) {
  const {
    groups,
    range,
    now,
    onItemClick,
    onGroupClick,
    dayWidth = 44,
    labelWidth = 224,
    maxHeight = 560,
    className,
    footer,
    empty,
    ariaLabel,
  } = props
  const t = useTranslate(messages)
  const i18n = useOptionalI18n()
  const locale = i18n?.locale ?? 'zh-CN'

  const scrollRef = useRef<HTMLDivElement>(null)
  const [viewportWidth, setViewportWidth] = useState(0)
  const [initialNow] = useState(() => Date.now())

  useEffect(() => {
    const element = scrollRef.current
    if (!element) return

    const measure = () => {
      setViewportWidth(element.clientWidth)
    }
    measure()

    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure)
      return () => window.removeEventListener('resize', measure)
    }

    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const rangeStart = getStartOfDay(range.start)
  const rangeEnd = getStartOfDay(range.end) + DAY
  const totalDays = Math.max(1, Math.round((rangeEnd - rangeStart) / DAY))

  const today = useMemo(() => getStartOfDay(now ?? initialNow), [now, initialNow])

  const days = useMemo<DayColumn[]>(() => {
    return Array.from({ length: totalDays }, (_, index) => {
      const time = rangeStart + index * DAY
      const date = new Date(time)
      return {
        time,
        date,
        weekend: isWeekend(date),
        today: time === today,
      }
    })
  }, [rangeStart, totalDays, today])

  const monthSegments = useMemo(() => buildMonthSegments(days), [days])
  const todayIndex = days.findIndex(day => day.today)
  // 时间轴至少铺满可视区，避免宽屏下右侧留下大片空白；可视区更窄时才横向滚动
  const minAxisWidth = totalDays * dayWidth
  const axisWidth = Math.max(minAxisWidth, Math.max(0, viewportWidth - labelWidth))
  const effectiveDayWidth = axisWidth / totalDays
  const totalWidth = labelWidth + axisWidth

  const weekdayLabels = useMemo(() => {
    const formatter = new Intl.DateTimeFormat(locale, { weekday: 'narrow' })
    return days.map(day => formatter.format(day.date))
  }, [days, locale])

  const visibleGroups = useMemo(
    () => groups.filter(group => group.items.length > 0),
    [groups],
  )
  const itemCount = useMemo(
    () => visibleGroups.reduce((sum, group) => sum + group.items.length, 0),
    [visibleGroups],
  )

  if (itemCount === 0) {
    return (
      <SurfaceCardShell className={className}>
        <SurfaceCardBody className="flex min-h-40 items-center justify-center text-ui-sm text-muted-foreground">
          {empty ?? t('empty')}
        </SurfaceCardBody>
      </SurfaceCardShell>
    )
  }

  const gridStyle: CSSProperties = {
    width: axisWidth,
  }

  return (
    <SurfaceCardShell className={className}>
      <div
        ref={scrollRef}
        data-slot="gantt-scroll"
        className="overflow-auto bg-(--cf-surface-elevated)"
        style={{ maxHeight: typeof maxHeight === 'number' ? `${maxHeight}px` : maxHeight }}
      >
        <div style={{ width: totalWidth }} role="table" aria-label={ariaLabel}>
          {/* 表头 */}
          <SurfaceCardHeader
            contentInset
            className="sticky top-0 z-20 h-auto items-stretch justify-start gap-0 px-0 pb-2 shadow-[0_1px_3px_rgb(0_0_0/0.06)]"
            role="row"
          >
            <div
              className="sticky left-0 z-30 flex shrink-0 flex-col justify-center border-r border-border bg-(--cf-surface-elevated) px-4 py-2"
              style={{ width: labelWidth }}
              role="columnheader"
            >
              <span className="text-ui-2xs font-medium text-muted-foreground">
                {t('columns')}
              </span>
            </div>
            <div
              className="relative flex shrink-0 flex-col bg-(--cf-surface-elevated)"
              style={gridStyle}
              role="columnheader"
            >
              <div className="flex">
                {monthSegments.map(segment => (
                  <div
                    key={segment.key}
                    className="shrink-0 whitespace-nowrap px-2 pt-1.5 text-ui-2xs font-medium text-muted-foreground"
                    style={{ width: segment.span * effectiveDayWidth }}
                  >
                    {segment.label}
                  </div>
                ))}
              </div>
              <div className="flex">
                {days.map((day, index) => (
                  <div
                    key={day.time}
                    className={mergeClassNames(
                      'relative flex shrink-0 flex-col items-center gap-0.5 border-r border-border/50 py-1',
                      day.weekend && 'bg-(--cf-surface-recessed)/50',
                      day.today && 'bg-(--cf-primary-soft)',
                    )}
                    style={{ width: effectiveDayWidth }}
                  >
                    {day.today && (
                      <>
                        <span
                          className="absolute inset-x-1 top-0 h-0.5 rounded-full bg-primary"
                          aria-hidden="true"
                        />
                        <span className="sr-only">{t('today')}</span>
                      </>
                    )}
                    <span
                      className={mergeClassNames(
                        'text-ui-2xs leading-none',
                        day.today ? 'font-semibold text-primary' : 'text-muted-foreground',
                      )}
                    >
                      {weekdayLabels[index]}
                    </span>
                    <span
                      className={mergeClassNames(
                        'text-ui-xs leading-none tabular-nums',
                        day.today ? 'font-semibold text-primary' : 'text-foreground',
                      )}
                    >
                      {day.date.getDate()}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </SurfaceCardHeader>

          {/*
            月份与日期属于甘特图表头，内容面从表头下方开始。
            保留 SurfaceCardBody 的圆角、上边框与阴影，但不向表头内嵌。
          */}
          <SurfaceCardBody contentInset className="mt-0 px-0 pb-0">
            {visibleGroups.map(group => (
              <div key={group.id} role="rowgroup">
                {/* 分组标题行 */}
                <div className="flex" role="row">
                  <div
                    className="sticky left-0 z-10 flex shrink-0 items-center gap-2 border-b border-r border-border bg-card px-4 py-1.5"
                    style={{ width: labelWidth }}
                    role="rowheader"
                  >
                    {onGroupClick ? (
                      <button
                        type="button"
                        className="min-w-0 truncate text-left text-ui-sm font-semibold text-foreground hover:text-primary"
                        onClick={() => onGroupClick(group)}
                      >
                        {group.title}
                      </button>
                    ) : (
                      <span className="min-w-0 truncate text-ui-sm font-semibold text-foreground">
                        {group.title}
                      </span>
                    )}
                    <span className="ml-auto shrink-0 rounded-full bg-card px-1.5 text-ui-2xs leading-4 text-muted-foreground ring-1 ring-border/60">
                      {group.items.length}
                    </span>
                  </div>
                  <div
                    className="flex shrink-0 items-center border-b border-border bg-card px-3"
                    style={gridStyle}
                    role="cell"
                  >
                    {group.description !== undefined && (
                      <span className="truncate text-ui-2xs text-muted-foreground">{group.description}</span>
                    )}
                  </div>
                </div>
  
                {/* 任务行 */}
                {group.items.map((item) => {
                  const itemStart = getStartOfDay(item.start)
                  const itemEnd = item.end ? getStartOfDay(item.end) + DAY : rangeEnd
                  const left = clamp((itemStart - rangeStart) / DAY, 0, totalDays) * effectiveDayWidth
                  const right = clamp((itemEnd - rangeStart) / DAY, 0, totalDays) * effectiveDayWidth
                  const width = Math.max(8, right - left)
                  const toneColor = TONE_COLORS[item.tone ?? 'neutral']
                  const rangeVisible = itemEnd > rangeStart && itemStart < rangeEnd
  
                  return (
                    <div
                      key={item.id}
                      className="group/row flex"
                      role="row"
                    >
                      <div
                        className="sticky left-0 z-10 flex shrink-0 items-center gap-2 border-b border-r border-border bg-card px-4 py-2"
                        style={{ width: labelWidth }}
                        role="rowheader"
                      >
                        <span
                          className="size-1.5 shrink-0 rounded-full"
                          style={{ backgroundColor: toneColor }}
                          aria-hidden="true"
                        />
                        <button
                          type="button"
                          className="min-w-0 flex-1 truncate text-left text-ui-sm text-foreground transition-colors hover:text-primary disabled:cursor-default disabled:hover:text-foreground"
                          onClick={() => onItemClick?.(item, group)}
                          disabled={item.disabled || !onItemClick}
                          title={item.tooltip}
                        >
                          {item.title}
                        </button>
                        {item.status !== undefined && (
                          <span className="shrink-0 text-ui-2xs text-muted-foreground">{item.status}</span>
                        )}
                      </div>
                      <div
                        className="relative shrink-0 border-b border-border/60 group-hover/row:bg-(--cf-surface-hover)"
                        style={gridStyle}
                        role="cell"
                      >
                        <DayGrid days={days} dayWidth={effectiveDayWidth} />
                        {todayIndex >= 0 && (
                          <div
                            className="pointer-events-none absolute inset-y-0 z-[1] w-px bg-(--cf-danger)/50"
                            style={{ left: todayIndex * effectiveDayWidth + effectiveDayWidth / 2 }}
                            aria-hidden="true"
                          />
                        )}
                        {rangeVisible && (
                          <button
                            type="button"
                            className="@container absolute top-1/2 z-[2] flex h-7 -translate-y-1/2 items-center overflow-visible rounded-(--radius-ui-sm) border border-(--cf-line) bg-(--cf-surface) text-left text-ui-2xs text-foreground shadow-[0_1px_2px_rgb(0_0_0/0.04)] transition-[background-color,border-color,box-shadow,transform] hover:bg-(--cf-surface-hover) hover:shadow-[0_2px_6px_rgb(0_0_0/0.08)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-default"
                            style={{
                              left,
                              width,
                            }}
                            onClick={() => onItemClick?.(item, group)}
                            disabled={item.disabled || !onItemClick}
                            title={item.tooltip ?? (typeof item.title === 'string' ? item.title : undefined)}
                          >
                            {/* 标签吸附在左侧固定列右侧，横向滚动时文案保持可见 */}
                            <span
                              className="sticky flex h-full min-w-0 max-w-full items-center gap-1.5 px-2"
                              style={{ left: labelWidth }}
                            >
                              <span
                                className="size-1.5 shrink-0 rounded-full"
                                style={{ backgroundColor: toneColor }}
                                aria-hidden="true"
                              />
                              <span className="min-w-0 flex-1 truncate font-medium">
                                {item.barLabel ?? item.title}
                              </span>
                              {item.meta !== undefined && (
                                <span className="hidden shrink-0 rounded-full bg-(--cf-surface-recessed) px-1.5 py-0.5 text-ui-2xs font-medium leading-none text-muted-foreground @[10rem]:inline">
                                  {item.meta}
                                </span>
                              )}
                            </span>
                          </button>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            ))}
          </SurfaceCardBody>
        </div>
      </div>
      {footer !== undefined && (
        <div data-slot="gantt-footer" className="shrink-0">
          {footer}
        </div>
      )}
    </SurfaceCardShell>
  )
}

interface DayGridProps {
  readonly days: readonly DayColumn[]
  readonly dayWidth: number
}

function DayGrid(props: DayGridProps) {
  const { days, dayWidth } = props
  return (
    <div className="pointer-events-none absolute inset-0 flex" aria-hidden="true">
      {days.map(day => (
        <div
          key={day.time}
          className={mergeClassNames(
            'h-full shrink-0 border-r border-border/40 last:border-r-0',
            day.weekend && 'bg-(--cf-surface-recessed)/40',
          )}
          style={{ width: dayWidth }}
        />
      ))}
    </div>
  )
}

