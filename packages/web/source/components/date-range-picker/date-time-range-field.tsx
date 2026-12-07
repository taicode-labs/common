import { useState } from 'react'
import { CalendarRangeIcon, ChevronDownIcon } from 'lucide-react'

import { useTranslate } from '../../core/builtin/i18n/use-translate.js'
import { Popover, PopoverContent, PopoverTrigger } from '../../ui/popover.js'
import { mergeClassNames } from '../../utils/merge-class-names/index.js'

import { DateRangePicker } from './date-range-picker.js'
import { useDayPickerLocale } from './use-day-picker-locale.js'
import { formatPickerDate, isEmptyDateRange } from './utils.js'

import type { ReactElement } from 'react'
import type { Locale } from 'react-day-picker'
import type { DateRangeValue } from './utils.js'

const messages = {
  'zh-CN': {
    placeholder: '选择投放时间',
    start: '立即生效',
    end: '长期有效',
  },
  'en-US': {
    placeholder: 'Select schedule',
    start: 'Starts immediately',
    end: 'No end date',
  },
}

export interface DateTimeRangeFieldProps {
  value: DateRangeValue | undefined
  onChange(value: DateRangeValue | undefined): void
  locale?: Locale
  disabled?: boolean
  id?: string
  className?: string
  'aria-invalid'?: boolean
}

/** 自然日 + 分钟级时间的区间字段，供公告排期等业务使用。 */
export function DateTimeRangeField(props: DateTimeRangeFieldProps): ReactElement {
  const { value, onChange, locale: requestedLocale, disabled = false, id, className, ...aria } = props
  const t = useTranslate(messages)
  const locale = useDayPickerLocale(requestedLocale)
  const [open, setOpen] = useState(false)

  const content = isEmptyDateRange(value)
    ? t('placeholder')
    : `${value?.from === undefined ? t('start') : formatPickerDate(value.from, locale, true)}`
      + ' → '
      + `${value?.to === undefined ? t('end') : formatPickerDate(value.to, locale, true)}`

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          id={id}
          type="button"
          disabled={disabled}
          aria-invalid={aria['aria-invalid']}
          className={mergeClassNames(
            'flex h-(--control-md) w-full min-w-0 items-center gap-2 rounded-(--radius-ui-md) bg-card px-3 text-left text-ui-md',
            'shadow-[0_0_0_1px_var(--cf-line-overlay),0_1px_2px_rgb(0_0_0/0.04)]',
            'outline-none transition-colors hover:bg-(--cf-surface-recessed)',
            'focus-visible:ring-2 focus-visible:ring-ring aria-invalid:ring-2 aria-invalid:ring-destructive/20',
            'disabled:pointer-events-none disabled:opacity-45',
            className,
          )}
          aria-expanded={open}
        >
          <CalendarRangeIcon className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1 truncate">{content}</span>
          <ChevronDownIcon className="size-3 shrink-0 text-muted-foreground" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        collisionPadding={12}
        className="max-h-[min(38rem,calc(100dvh-6rem))] w-[min(33rem,calc(100vw-2rem))] overflow-y-auto p-0"
      >
        <DateRangePicker
          value={value}
          onChange={onChange}
          onClose={() => setOpen(false)}
          locale={locale}
          presets={false}
          withTime
          closeOnComplete={false}
        />
      </PopoverContent>
    </Popover>
  )
}
