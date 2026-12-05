import { useState } from 'react'
import { CalendarRangeIcon, CheckIcon, ChevronDownIcon } from 'lucide-react'

import { Button } from '../../ui/button.js'
import { Popover, PopoverContent, PopoverTrigger } from '../../ui/popover.js'
import { mergeClassNames } from '../../utils/merge-class-names/index.js'

import type { ReactElement } from 'react'

export interface DateRangePresetOption<T extends string | number> {
  readonly value: T
  readonly label: string
  /** 服务端按自然日查询时使用；不传则只作为前端枚举 */
  readonly days?: number
}

export interface DateRangePresetSelectProps<T extends string | number> {
  value: T
  options: readonly DateRangePresetOption<T>[]
  onChange(value: T): void
  ariaLabel?: string
  className?: string
}

/**
 * 固定区间选择器，供统计页使用。
 *
 * 与日期范围表单共享同一套触发器、浮层、选中态和键盘行为；统计接口只接受
 * 7/14/30 这类预设时使用它，不要在各页面手写分段按钮。
 */
export function DateRangePresetSelect<T extends string | number>(
  props: DateRangePresetSelectProps<T>,
): ReactElement {
  const { value, options, onChange, ariaLabel, className } = props
  const [open, setOpen] = useState(false)
  const selected = options.find(option => option.value === value)

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-label={ariaLabel}
          aria-expanded={open}
          className={mergeClassNames('justify-between gap-2', className)}
        >
          <CalendarRangeIcon className="size-3.5 text-muted-foreground" />
          <span>{selected?.label ?? value}</span>
          <ChevronDownIcon className="size-3 text-muted-foreground" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-48 p-1" collisionPadding={12}>
        <div role="listbox" aria-label={ariaLabel} className="flex flex-col">
          {options.map(option => {
            const active = option.value === value
            return (
              <button
                key={String(option.value)}
                type="button"
                role="option"
                aria-selected={active}
                className={mergeClassNames(
                  'flex h-8 items-center gap-2 rounded-(--radius-ui-sm) px-2 text-left text-ui-sm outline-none',
                  'hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring',
                  active ? 'font-medium text-foreground' : 'text-muted-foreground',
                )}
                onClick={() => {
                  onChange(option.value)
                  setOpen(false)
                }}
              >
                <CheckIcon className={mergeClassNames('size-3.5 shrink-0', active ? 'opacity-100' : 'opacity-0')} />
                <span className="truncate">{option.label}</span>
              </button>
            )
          })}
        </div>
      </PopoverContent>
    </Popover>
  )
}
