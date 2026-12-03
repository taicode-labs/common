import * as React from 'react'
import { useRef, useEffect } from 'react'
import { DayPicker, getDefaultClassNames, useDayPicker, type DayButton, type Locale } from 'react-day-picker'
import { ChevronLeftIcon, ChevronRightIcon, ChevronDownIcon } from 'lucide-react'

import { mergeClassNames } from '../utils/merge-class-names/index.js'
import { buttonVariants } from './button.js'

import type { Button } from './button.js'

type CalendarDayButtonParams = { locale?: Partial<Locale> }

type CalendarParams = {
  buttonVariant?: React.ComponentProps<typeof Button>['variant']
}

function Calendar(params: React.ComponentProps<typeof DayPicker> & CalendarParams) {
  const { className, classNames, showOutsideDays = true, captionLayout = 'label', buttonVariant = 'ghost', locale, formatters, components, ...props } = params
  const defaultClassNames = getDefaultClassNames()

  return (
    <DayPicker
      showOutsideDays={showOutsideDays}
      className={mergeClassNames(
        'p-3 [--cell-radius:var(--radius-ui-sm)] [--cell-size:--spacing(8)] bg-transparent group/calendar',
        String.raw`rtl:**:[.rdp-button\_next>svg]:rotate-180`,
        String.raw`rtl:**:[.rdp-button\_previous>svg]:rotate-180`,
        className,
      )}
      captionLayout={captionLayout}
      locale={locale}
      formatters={{
        formatMonthDropdown: (date) => date.toLocaleString(locale?.code, { month: 'short' }),
        ...formatters,
      }}
      classNames={{
        root: mergeClassNames('w-fit', defaultClassNames.root),
        months: mergeClassNames('relative flex flex-col gap-x-6 gap-y-4 md:flex-row', defaultClassNames.months),
        month: mergeClassNames('flex w-full min-w-[calc(var(--cell-size)*7)] flex-col gap-3', defaultClassNames.month),
        nav: mergeClassNames('absolute inset-x-0 top-0 flex items-center justify-between gap-1', defaultClassNames.nav),
        button_previous: mergeClassNames(
          buttonVariants({ variant: buttonVariant }),
          'size-8 p-0 select-none aria-disabled:opacity-40',
          defaultClassNames.button_previous,
        ),
        button_next: mergeClassNames(
          buttonVariants({ variant: buttonVariant }),
          'size-8 p-0 select-none aria-disabled:opacity-40',
          defaultClassNames.button_next,
        ),
        month_caption: mergeClassNames(
          'flex h-8 w-full items-center justify-center px-9',
          defaultClassNames.month_caption,
        ),
        dropdowns: mergeClassNames('w-full flex items-center text-ui-sm font-medium justify-center h-(--cell-size) gap-1.5', defaultClassNames.dropdowns),
        dropdown_root: mergeClassNames('relative rounded-(--cell-radius)', defaultClassNames.dropdown_root),
        dropdown: mergeClassNames('absolute bg-popover inset-0 opacity-0', defaultClassNames.dropdown),
        caption_label: mergeClassNames(
          'select-none font-medium text-foreground',
          captionLayout === 'label'
            ? 'text-ui-sm'
            : 'rounded-(--cell-radius) flex items-center gap-1 text-ui-sm [&>svg]:text-muted-foreground [&>svg]:size-3.5',
          defaultClassNames.caption_label,
        ),
        table: 'w-full',
        weekdays: mergeClassNames('grid w-full grid-cols-7', defaultClassNames.weekdays),
        weekday: mergeClassNames(
          'flex h-8 select-none items-center justify-center text-ui-2xs font-medium text-muted-foreground',
          defaultClassNames.weekday,
        ),
        // 行与行之间不留空隙，让选中区间连成一条完整的色带。
        week: mergeClassNames('grid w-full grid-cols-7', defaultClassNames.week),
        week_number_header: mergeClassNames('select-none w-(--cell-size)', defaultClassNames.week_number_header),
        week_number: mergeClassNames('text-ui-xs select-none text-muted-foreground', defaultClassNames.week_number),
        day: mergeClassNames(
          'relative aspect-square select-none p-0 text-center',
          '[&[data-today=true]_button]:font-semibold',
          defaultClassNames.day,
        ),
        range_start: mergeClassNames('rounded-(--cell-radius)', defaultClassNames.range_start),
        // 中段直接用底层色块连成一条带；两端由按钮自己填充，不会出现断开的小圆角。
        range_middle: mergeClassNames('rounded-none bg-primary/15', defaultClassNames.range_middle),
        range_end: mergeClassNames('rounded-(--cell-radius)', defaultClassNames.range_end),
        today: defaultClassNames.today,
        outside: mergeClassNames('text-muted-foreground aria-selected:text-muted-foreground', defaultClassNames.outside),
        disabled: mergeClassNames('text-muted-foreground opacity-50', defaultClassNames.disabled),
        hidden: mergeClassNames('invisible', defaultClassNames.hidden),
        ...classNames,
      }}
      components={{
        Root: ({ className, rootRef, ...props }) => {
          return <div data-slot="calendar" ref={rootRef} className={mergeClassNames(className)} {...props} />
        },
        Chevron: ({ className, orientation, ...props }) => {
          if (orientation === 'left') {
            return <ChevronLeftIcon className={mergeClassNames('size-4', className)} {...props} />
          }

          if (orientation === 'right') {
            return <ChevronRightIcon className={mergeClassNames('size-4', className)} {...props} />
          }

          return <ChevronDownIcon className={mergeClassNames('size-4', className)} {...props} />
        },
        DayButton: ({ ...props }) => <CalendarDayButton locale={locale} {...props} />,
        WeekNumber: ({ children, ...props }) => {
          return (
            <td {...props}>
              <div className="flex size-(--cell-size) items-center justify-center text-center">{children}</div>
            </td>
          )
        },
        ...components,
      }}
      {...props}
    />
  )
}

type NormalizedRange = { readonly from: Date; readonly to: Date }

function normalizeRange(value: unknown): NormalizedRange | null {
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    const record = value as { from?: unknown; to?: unknown }
    if (record.from instanceof Date && record.to instanceof Date) {
      return { from: record.from, to: record.to }
    }
  }
  return null
}

function offsetDay(value: Date, amount: number): Date {
  const next = new Date(value)
  next.setDate(next.getDate() + amount)
  return next
}

function isSameCalendarDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
}

function CalendarDayButton(
  params: React.ComponentProps<typeof DayButton> & CalendarDayButtonParams,
) {
  const { className, day, modifiers, locale, ...props } = params
  const { selected } = useDayPicker()

  const ref = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (modifiers.focused) ref.current?.focus()
  }, [modifiers.focused])

  const range = normalizeRange(selected)
  // 区间色带在紧邻起点/终点的第一天补上圆角，形成与虚线端点一致的收口。
  const roundBandLeft = modifiers.range_middle
    && range !== null
    && isSameCalendarDay(offsetDay(range.from, 1), day.date)
  const roundBandRight = modifiers.range_middle
    && range !== null
    && isSameCalendarDay(offsetDay(range.to, -1), day.date)

  return (
    <button
      ref={ref}
      type="button"
      data-day={day.date.toLocaleDateString(locale?.code)}
      data-selected-single={modifiers.selected && !modifiers.range_start && !modifiers.range_end && !modifiers.range_middle}
      data-range-start={modifiers.range_start}
      data-range-end={modifiers.range_end}
      data-range-middle={modifiers.range_middle}
      className={mergeClassNames(
        'relative z-10 flex size-full items-center justify-center rounded-(--cell-radius) border-0 bg-transparent p-0 text-ui-sm font-normal leading-none text-foreground outline-none transition-colors',
        'hover:bg-accent hover:text-accent-foreground',
        'focus-visible:ring-2 focus-visible:ring-ring/45',
        'disabled:pointer-events-none',
        'data-[selected-single=true]:bg-primary data-[selected-single=true]:text-primary-foreground',
        'data-[range-start=true]:bg-primary data-[range-start=true]:text-primary-foreground',
        'data-[range-end=true]:bg-primary data-[range-end=true]:text-primary-foreground',
        roundBandLeft ? 'rounded-l-(--cell-radius)' : '',
        roundBandRight ? 'rounded-r-(--cell-radius)' : '',
        className,
      )}
      {...props}
    />
  )
}

export { Calendar, CalendarDayButton }
