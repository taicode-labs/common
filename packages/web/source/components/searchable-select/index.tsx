import type React from 'react'
import { useMemo, useState } from 'react'
import { Check } from 'lucide-react'

import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandList,
} from '../../ui/command.js'
import { Input } from '../../ui/input.js'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '../../ui/popover.js'
import { mergeClassNames } from '../../utils/merge-class-names/index.js'
import { createFuzzySearch } from '../../utils/fuzzy/index.js'

export interface SearchableSelectProps<T = string> {
  /** 输入框 id，用于关联表单 Label */
  id?: string
  /** 当前选中值 */
  value: T
  /** 可选项列表 */
  options: T[]
  /** 是否加载中 */
  loading?: boolean
  /** 值变化回调 */
  onChange: (value: T) => void
  /** 将选项转换为显示文本 */
  displayValue: (item: T) => string
  /** 输入框占位符 */
  placeholder?: string
  /** 无匹配时是否允许创建新项 */
  creatable?: boolean
  /** 创建新项时的文案模板 */
  createLabel?: (query: string) => string
  /** 自定义 className */
  className?: string
}

/**
 * 通用可搜索下拉选择器
 *
 * 基于 Popover + Command 构建，支持本地过滤、键盘导航和选中标记。
 *
 * @example
 * ```tsx
 * const [value, setValue] = useState('')
 *
 * <SearchableSelect
 *   value={value}
 *   options={['Apple', 'Banana', 'Cherry']}
 *   onChange={setValue}
 *   displayValue={(item) => item}
 *   placeholder="Select fruit..."
 * />
 * ```
 */
export function SearchableSelect<T = string>(props: SearchableSelectProps<T>) {
  const {
    value,
    options,
    id,
    loading = false,
    onChange,
    displayValue,
    placeholder = 'Select...',
    creatable = false,
    createLabel = (query) => `Create: ${query}`,
    className,
  } = props

  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)

  const search = useMemo(
    () => createFuzzySearch(options.map(item => ({ item, text: displayValue(item) }))),
    [options, displayValue],
  )
  const matched = query.trim() === '' ? options : search(query)

  const handleSelect = (item: T) => {
    onChange(item)
    setQuery('')
    setOpen(false)
  }

  const display = displayValue(value) || query

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <div className={mergeClassNames('relative', className)}>
          <Input
            id={id}
            value={display}
            onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
              setQuery(event.target.value)
              if (!open) setOpen(true)
            }}
            onFocus={() => setOpen(true)}
            placeholder={placeholder}
            className="w-full"
            aria-label={placeholder}
            disabled={loading}
          />
        </div>
      </PopoverTrigger>

      <PopoverContent
        className="w-[var(--radix-popover-trigger-width)] p-0"
        align="start"
        onOpenAutoFocus={(e: Event) => e.preventDefault()}
      >
        <Command shouldFilter={false}>
          <CommandList>
            {matched.length > 0 ? (
              <CommandGroup>
                {matched.map((item, index) => {
                  const label = displayValue(item)
                  const isSelected = displayValue(value) === label
                  return (
                    <CommandItem
                      key={`${displayValue(item)}-${index}`}
                      value={label}
                      onSelect={() => handleSelect(item)}
                    >
                      <Check
                        className={mergeClassNames(
                          'mr-2 h-4 w-4',
                          isSelected ? 'opacity-100' : 'opacity-0',
                        )}
                      />
                      {label}
                    </CommandItem>
                  )
                })}
              </CommandGroup>
            ) : (
              <CommandEmpty>
                {creatable && query && (
                  <CommandItem
                    value={query}
                    onSelect={() => handleSelect(query as T)}
                  >
                    {createLabel(query)}
                  </CommandItem>
                )}
              </CommandEmpty>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
