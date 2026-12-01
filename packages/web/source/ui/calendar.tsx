import * as React from 'react'
import { useRef, useEffect } from 'react'
import { DayPicker, getDefaultClassNames, type DayButton, type Locale } from 'react-day-picker'

import { mergeClassNames } from '../utils/merge-class-names/index.js'
import { Button, buttonVariants } from './button.js'
import { ChevronLeftIcon, ChevronRightIcon, ChevronDownIcon } from 'lucide-react'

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
        'p-3 [--cell-radius:var(--radius-md)] [--cell-size:--spacing(8)] bg-background group/calendar [[data-slot=card-content]_&]:bg-transparent [[data-slot=popover-content]_&]:bg-transparent',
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
        months: mergeClassNames('flex gap-4 flex-col md:flex-row relative', defaultClassNames.months),
        month: mergeClassNames('flex flex-col w-full gap-4', defaultClassNames.month),
        nav: mergeClassNames('flex items-center gap-1 w-full absolute top-0 inset-x-0 justify-between', defaultClassNames.nav),
        button_previous: mergeClassNames(
          buttonVariants({ variant: buttonVariant }),
          'size-(--cell-size) aria-disabled:opacity-50 p-0 select-none',
          defaultClassNames.button_previous,
        ),
        button_next: mergeClassNames(
          buttonVariants({ variant: buttonVariant }),
          'size-(--cell-size) aria-disabled:opacity-50 p-0 select-none',
          defaultClassNames.button_next,
        ),
        month_caption: mergeClassNames(
          'flex items-center justify-center h-(--cell-size) w-full px-(--cell-size)',
          defaultClassNames.month_caption,
        ),
        dropdowns: mergeClassNames('w-full flex items-center text-ui-sm font-medium justify-center h-(--cell-size) gap-1.5', defaultClassNames.dropdowns),
        dropdown_root: mergeClassNames('relative rounded-(--cell-radius)', defaultClassNames.dropdown_root),
        dropdown: mergeClassNames('absolute bg-popover inset-0 opacity-0', defaultClassNames.dropdown),
        caption_label: mergeClassNames(
          'select-none font-medium',
          captionLayout === 'label'
            ? 'text-ui-sm'
            : 'rounded-(--cell-radius) flex items-center gap-1 text-ui-sm [&>svg]:text-muted-foreground [&>svg]:size-3.5',
          defaultClassNames.caption_label,
        ),
        table: 'w-full border-collapse',
        weekdays: mergeClassNames('flex', defaultClassNames.weekdays),
        weekday: mergeClassNames(
          'text-muted-foreground rounded-(--cell-radius) flex-1 font-normal text-ui-xs select-none',
          defaultClassNames.weekday,
        ),
        week: mergeClassNames('flex w-full mt-2', defaultClassNames.week),
        week_number_header: mergeClassNames('select-none w-(--cell-size)', defaultClassNames.week_number_header),
        week_number: mergeClassNames('text-ui-xs select-none text-muted-foreground', defaultClassNames.week_number),
        day: mergeClassNames(
          'relative w-full rounded-(--cell-radius) h-full p-0 text-center [&:last-child[data-selected=true]_button]:rounded-r-(--cell-radius) group/day aspect-square select-none',
          props.showWeekNumber
            ? '[&:nth-child(2)[data-selected=true]_button]:rounded-l-(--cell-radius)'
            : '[&:first-child[data-selected=true]_button]:rounded-l-(--cell-radius)',
          defaultClassNames.day,
        ),
        range_start: mergeClassNames(
          'rounded-l-(--cell-radius) bg-muted relative after:bg-muted after:absolute after:inset-y-0 after:w-4 after:right-0 -z-0 isolate',
          defaultClassNames.range_start,
        ),
        range_middle: mergeClassNames('rounded-none', defaultClassNames.range_middle),
        range_end: mergeClassNames(
          'rounded-r-(--cell-radius) bg-muted relative after:bg-muted after:absolute after:inset-y-0 after:w-4 after:left-0 -z-0 isolate',
          defaultClassNames.range_end,
        ),
        today: mergeClassNames('bg-muted text-foreground rounded-(--cell-radius) data-[selected=true]:rounded-none', defaultClassNames.today),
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

function CalendarDayButton(
  params: React.ComponentProps<typeof DayButton> & CalendarDayButtonParams,
) {
  const { className, day, modifiers, locale, ...props } = params
  const defaultClassNames = getDefaultClassNames()

  const ref = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (modifiers.focused) ref.current?.focus()
  }, [modifiers.focused])

  return (
    <Button
      ref={ref}
      variant="ghost"
      size="icon"
      data-day={day.date.toLocaleDateString(locale?.code)}
      data-selected-single={modifiers.selected && !modifiers.range_start && !modifiers.range_end && !modifiers.range_middle}
      data-range-start={modifiers.range_start}
      data-range-end={modifiers.range_end}
      data-range-middle={modifiers.range_middle}
      className={mergeClassNames(
        'data-[selected-single=true]:bg-primary data-[selected-single=true]:text-primary-foreground data-[range-middle=true]:bg-muted data-[range-middle=true]:text-foreground data-[range-start=true]:bg-primary data-[range-start=true]:text-primary-foreground data-[range-end=true]:bg-primary data-[range-end=true]:text-primary-foreground group-data-[focused=true]/day:border-ring group-data-[focused=true]/day:ring-ring/50 dark:hover:text-foreground relative isolate z-10 flex aspect-square size-auto w-full min-w-(--cell-size) flex-col gap-1 border-0 leading-none font-normal group-data-[focused=true]/day:relative group-data-[focused=true]/day:z-10 group-data-[focused=true]/day:ring-2 data-[range-end=true]:rounded-(--cell-radius) data-[range-end=true]:rounded-r-(--cell-radius) data-[range-middle=true]:rounded-none data-[range-start=true]:rounded-(--cell-radius) data-[range-start=true]:rounded-l-(--cell-radius) [&>span]:text-ui-xs [&>span]:opacity-70',
        defaultClassNames.day,
        className,
      )}
      {...props}
    />
  )
}

export { Calendar, CalendarDayButton }
