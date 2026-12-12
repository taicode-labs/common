import type React from 'react'
import type { ReactNode } from 'react'
import { useMemo, useState } from 'react'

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
  /**
   * 额外参与模糊匹配的文本（如 slug、上游标识、描述）。
   *
   * 只影响搜索，不影响显示：调用方可以把「显示名」和「可搜索的补充读数」
   * 分开提供，避免为了能搜到 slug 而把 slug 拼进给用户看的名字里。
   */
  searchText?: (item: T) => string
  /** 选项右侧的补充说明（如协议列表），随选项一起渲染 */
  descriptionValue?: (item: T) => ReactNode
  /** 输入框占位符 */
  placeholder?: string
  /** 无匹配且不可创建时的空状态文案 */
  emptyText?: ReactNode
  /** 最多渲染多少条匹配项，避免上万条候选一次性铺满可访问性树 */
  maxVisibleOptions?: number
  /** 结果被截断时的提示，参数为未显示的条数 */
  moreText?: (hiddenCount: number) => ReactNode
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
    searchText,
    descriptionValue,
    placeholder = 'Select...',
    emptyText,
    maxVisibleOptions = 100,
    moreText,
    creatable = false,
    createLabel = (query) => `Create: ${query}`,
    className,
  } = props

  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)

  const search = useMemo(
    () => createFuzzySearch(options.map(item => ({
      item,
      text: searchText === undefined ? displayValue(item) : `${displayValue(item)} ${searchText(item)}`,
      fields: searchText === undefined
        ? [displayValue(item)]
        : [displayValue(item), searchText(item)],
    }))),
    [options, displayValue, searchText],
  )
  const matched = query.trim() === '' ? options : search(query)
  const visible = matched.slice(0, maxVisibleOptions)
  const hiddenCount = matched.length - visible.length

  const handleSelect = (item: T) => {
    onChange(item)
    setQuery('')
    setOpen(false)
  }

  // 打开并输入时展示输入内容，否则展示当前选中项的显示文本：
  // 否则选中一个值后，输入框会被选中项文本锁住，无法重新输入来换选。
  const display = open && query.trim() !== '' ? query : displayValue(value)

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
                {visible.map((item, index) => {
                  const label = displayValue(item)
                  const isSelected = displayValue(value) === label
                  const description = descriptionValue?.(item)
                  return (
                    <CommandItem
                      key={`${displayValue(item)}-${index}`}
                      value={label}
                      data-checked={isSelected}
                      onSelect={() => handleSelect(item)}
                    >
                      <span className="truncate">{label}</span>
                      {description !== undefined && description !== null && (
                        <span className="ml-auto shrink-0 pl-2 font-mono text-ui-2xs text-muted-foreground">
                          {description}
                        </span>
                      )}
                    </CommandItem>
                  )
                })}
                {hiddenCount > 0 && moreText !== undefined && (
                  <div className="px-2 py-1.5 text-ui-2xs text-muted-foreground">
                    {moreText(hiddenCount)}
                  </div>
                )}
              </CommandGroup>
            ) : (
              <CommandEmpty>
                {emptyText !== undefined && !creatable && (
                  <>{emptyText}</>
                )}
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
