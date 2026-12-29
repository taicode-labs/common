import '@testing-library/jest-dom/vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  MultiSelectFilterEditor,
  SelectFilterEditor,
  SortFilterEditor,
  SwitchFilterEditor,
  TextFilterEditor,
} from './editors.js'
import {
  createDateFilterField,
  createDateRangeFilterField,
  createMultiSelectFilterField,
  createSelectFilterField,
  createSortFilterField,
  createSwitchFilterField,
  createTextFilterField,
} from './fields.js'

import type { FilterSelectOption } from './editors.js'

describe('筛选字段工厂', () => {
  it('文本字段用去空格后的值判断是否生效', () => {
    const onChange = vi.fn()
    const field = createTextFilterField({
      key: 'keyword',
      label: '关键词',
      value: '  filter  ',
      onChange,
    })

    expect(field.active).toBe(true)
    expect(field.summary).toBe('filter')

    field.onRemove?.()
    expect(onChange).toHaveBeenCalledWith('')
  })

  it('日期字段支持自定义格式与清空', () => {
    const onChange = vi.fn()
    const field = createDateFilterField({
      key: 'createdOn',
      label: '创建日期',
      value: new Date(2026, 0, 5),
      onChange,
      format: (value) => `${value.getFullYear()}年${value.getMonth() + 1}月`,
    })
    const empty = createDateFilterField({
      key: 'createdOn',
      label: '创建日期',
      value: undefined,
      onChange,
    })

    expect(field.active).toBe(true)
    expect(field.summary).toBe('2026年1月')
    expect(empty.active).toBe(false)
    expect(empty.summary).toBe('')

    field.onRemove?.()
    expect(onChange).toHaveBeenCalledWith(undefined)
  })

  it('日期范围兼容单端选择，并给出更宽的编辑器', () => {
    const onChange = vi.fn()
    const range = createDateRangeFilterField({
      key: 'range',
      label: '时间范围',
      value: { from: new Date(2026, 0, 5), to: new Date(2026, 0, 9) },
      onChange,
    })
    const fromOnly = createDateRangeFilterField({
      key: 'range',
      label: '时间范围',
      value: { from: new Date(2026, 0, 5) },
      onChange,
    })
    const toOnly = createDateRangeFilterField({
      key: 'range',
      label: '时间范围',
      value: { from: undefined, to: new Date(2026, 0, 9) },
      onChange,
    })

    expect(range.summary).toBe('2026-01-05 ~ 2026-01-09')
    expect(fromOnly.summary).toBe('2026-01-05 ~')
    expect(toOnly.summary).toBe('~ 2026-01-09')
    expect(range.editorWidth).toBe(620)

    range.onRemove?.()
    expect(onChange).toHaveBeenCalledWith(undefined)
  })

  it('单选字段加入时切到第一个选项，清空回到不筛选', () => {
    const onChange = vi.fn()
    const options: ReadonlyArray<FilterSelectOption<'open' | 'done'>> = [
      { value: 'open', label: '未完成' },
      { value: 'done', label: '已完成' },
    ]
    const field = createSelectFilterField({
      key: 'status',
      label: '状态',
      value: 'done',
      options,
      onChange,
      allLabel: '全部状态',
    })

    expect(field.active).toBe(true)
    expect(field.summary).toBe('已完成')
    expect(field.placeholder).toBe('全部状态')

    field.onAdd?.()
    expect(onChange).toHaveBeenCalledWith('open')

    field.onRemove?.()
    expect(onChange).toHaveBeenCalledWith(undefined)
  })

  it('单选字段的 chip 摘要可以独立于下拉展示名', () => {
    const field = createSelectFilterField({
      key: 'eventClass',
      label: '事件类型',
      value: 'class-1',
      options: [
        { value: 'class-1', label: '密码变更', summary: 'security.password_changed' },
      ],
      onChange: vi.fn(),
    })

    expect(field.summary).toBe('security.password_changed')
  })

  it('多选字段摘要最多展开两项，清空后不再生效', () => {
    const onChange = vi.fn()
    const options = [
      { value: 'a', label: '甲' },
      { value: 'b', label: '乙' },
      { value: 'c', label: '丙' },
    ] as const
    const two = createMultiSelectFilterField({
      key: 'tags',
      label: '标签',
      value: ['a', 'c'],
      options,
      onChange,
    })
    const many = createMultiSelectFilterField({
      key: 'tags',
      label: '标签',
      value: ['a', 'b', 'c'],
      options,
      onChange,
    })
    const none = createMultiSelectFilterField({
      key: 'tags',
      label: '标签',
      value: [],
      options,
      onChange,
    })

    expect(two.summary).toBe('甲, 丙')
    expect(many.summary).toBe('甲, 乙 +1')
    expect(none.active).toBe(false)

    two.onRemove?.()
    expect(onChange).toHaveBeenCalledWith([])
  })

  it('排序字段按字段与方向生成摘要，加入时使用默认方向', () => {
    const onChange = vi.fn()
    const options = [
      { value: 'createdAt', label: '创建时间' },
      { value: 'title', label: '标题' },
    ] as const
    const field = createSortFilterField({
      key: 'sort',
      label: '排序',
      value: { key: 'title', direction: 'desc' },
      options,
      onChange,
      defaultDirection: 'desc',
    })
    const none = createSortFilterField({
      key: 'sort',
      label: '排序',
      value: undefined,
      options,
      onChange,
    })

    expect(field.active).toBe(true)
    expect(field.summary).toBe('标题 ↓')
    expect(none.active).toBe(false)
    expect(none.summary).toBe('')
    expect(none.placeholder).toBeUndefined()

    field.onAdd?.()
    expect(onChange).toHaveBeenCalledWith({ key: 'createdAt', direction: 'desc' })

    none.onRemove?.()
    expect(onChange).toHaveBeenCalledWith(undefined)
  })

  it('开关字段打开即生效，加入与移除分别写入 true / false', () => {
    const onChange = vi.fn()
    const on = createSwitchFilterField({
      key: 'starred',
      label: '重点',
      checked: true,
      onChange,
      summaryOn: '只看重点',
      summaryOff: '全部任务',
    })
    const off = createSwitchFilterField({
      key: 'starred',
      label: '重点',
      checked: false,
      onChange,
      summaryOff: '全部任务',
    })

    expect(on.active).toBe(true)
    expect(on.summary).toBe('只看重点')
    expect(off.active).toBe(false)
    expect(off.placeholder).toBe('全部任务')

    off.onAdd?.()
    expect(onChange).toHaveBeenCalledWith(true)

    on.onRemove?.()
    expect(onChange).toHaveBeenCalledWith(false)
  })
})

describe('筛选编辑器', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  const options: ReadonlyArray<FilterSelectOption<'open' | 'done'>> = [
    { value: 'open', label: '未完成' },
    { value: 'done', label: '已完成' },
  ]

  it('文本编辑器连续输入只在停止 3 秒后提交，回车立即提交', () => {
    vi.useFakeTimers()
    const onChange = vi.fn()

    render(
      <TextFilterEditor
        value=""
        onChange={onChange}
        close={vi.fn()}
        placeholder="搜索当前列表"
      />
    )

    fireEvent.change(screen.getByLabelText('搜索当前列表'), { target: { value: 'a' } })
    fireEvent.change(screen.getByLabelText('搜索当前列表'), { target: { value: 'abc' } })
    expect(onChange).not.toHaveBeenCalled()

    act(() => {
      vi.advanceTimersByTime(2999)
    })
    expect(onChange).not.toHaveBeenCalled()

    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(onChange).toHaveBeenCalledWith('abc')

    fireEvent.change(screen.getByLabelText('搜索当前列表'), { target: { value: 'latest' } })
    fireEvent.keyDown(screen.getByLabelText('搜索当前列表'), { key: 'Enter' })
    expect(onChange).toHaveBeenLastCalledWith('latest')
  })

  it('单选编辑器点中选项后回传值并收起', () => {
    const onChange = vi.fn()
    const close = vi.fn()

    render(
      <SelectFilterEditor
        options={options}
        value={undefined}
        onChange={onChange}
        close={close}
        allLabel="全部状态"
      />
    )

    fireEvent.click(screen.getByRole('option', { name: '未完成' }))

    expect(onChange).toHaveBeenCalledWith('open')
    expect(close).toHaveBeenCalledTimes(1)
  })

  it('可搜索单选编辑器按标签本地过滤', () => {
    render(
      <SelectFilterEditor
        options={options}
        value={undefined}
        onChange={vi.fn()}
        close={vi.fn()}
        searchable
      />
    )

    fireEvent.change(screen.getByLabelText('搜索选项'), { target: { value: '已' } })

    expect(screen.queryByText('未完成')).not.toBeInTheDocument()
    expect(screen.getByText('已完成')).toBeInTheDocument()
  })

  it('多选编辑器支持追加、清空与完成', () => {
    const onChange = vi.fn()
    const close = vi.fn()

    render(
      <MultiSelectFilterEditor
        options={options}
        value={['open']}
        onChange={onChange}
        close={close}
      />
    )

    fireEvent.click(screen.getByRole('option', { name: '已完成' }))
    expect(onChange).toHaveBeenCalledWith(['open', 'done'])

    fireEvent.click(screen.getByRole('button', { name: '清空' }))
    expect(onChange).toHaveBeenCalledWith([])

    fireEvent.click(screen.getByRole('button', { name: '完成' }))
    expect(close).toHaveBeenCalledTimes(1)
  })

  it('排序编辑器切换方向不收起，选中字段后回传并收起', () => {
    const onChange = vi.fn()
    const close = vi.fn()
    const sortOptions = [
      { value: 'createdAt', label: '创建时间' },
      { value: 'title', label: '标题' },
    ] as const

    render(
      <SortFilterEditor
        options={sortOptions}
        value={{ key: 'title', direction: 'asc' }}
        onChange={onChange}
        close={close}
        defaultDirection="desc"
      />
    )

    fireEvent.click(screen.getByRole('button', { name: '降序' }))
    expect(onChange).toHaveBeenCalledWith({ key: 'title', direction: 'desc' })
    expect(close).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('option', { name: '创建时间' }))
    expect(onChange).toHaveBeenLastCalledWith({ key: 'createdAt', direction: 'asc' })
    expect(close).toHaveBeenCalledTimes(1)
  })

  it('开关编辑器切换后只回传状态，不主动收起浮层', () => {
    const onChange = vi.fn()

    render(
      <SwitchFilterEditor
        checked={false}
        label="只看重点任务"
        onChange={onChange}
      />
    )

    fireEvent.click(screen.getByRole('switch'))

    expect(onChange).toHaveBeenCalledWith(true)
    expect(screen.getByRole('switch')).toBeInTheDocument()
  })
})
