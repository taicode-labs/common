import type { ReactNode } from 'react'

import { JsonView } from '../json-view/lazy/index.js'
import { ReferenceTag } from '../reference-tag/index.js'

export interface JsonValueTagProps {
  readonly value: unknown
  /** 浮层标题，例如配置 key 或设置项名称 */
  readonly label?: ReactNode
  /** 浮层说明 */
  readonly description?: ReactNode
  /** 展示摘要的最大字符数 */
  readonly maxLength?: number
  readonly toneKey?: string
  readonly className?: string
}

function toCompactJson(value: unknown): string {
  try {
    return JSON.stringify(value ?? null)
  } catch {
    return 'null'
  }
}

/** 生成 `{...}` 读法，完整内容由详情浮层承载 */
export function summarizeJsonValue(value: unknown, maxLength = 34): string {
  if (Array.isArray(value)) {
    return value.length === 0 ? '[]' : '[xxxxxx....]'
  }
  if (value !== null && typeof value === 'object') {
    return Object.keys(value).length === 0 ? '{}' : '{xxxxxx....}'
  }
  const text = toCompactJson(value)
  return text.length > maxLength ? `${text.slice(0, maxLength)}…` : text
}

/**
 * 紧凑 JSON 值标签。
 *
 * 表格里只展示截断后的 `{...}`，点击后以只读 JsonView 展示完整结构，
 * 并复用 ReferenceTag 的统一复制按钮与浮层交互。
 */
export function JsonValueTag(props: JsonValueTagProps) {
  const {
    value,
    label = 'JSON',
    description,
    maxLength = 34,
    toneKey,
    className,
  } = props
  const valueText = toCompactJson(value)

  return (
    <ReferenceTag
      mono
      truncate
      toneKey={toneKey ?? valueText}
      className={className}
      detail={{
        title: label,
        description,
        widthClassName: 'w-[min(34rem,calc(100vw-2rem))]',
        content: (
          <JsonView
            value={value}
            readonly
            className="h-[min(28rem,55dvh)]"
            minHeight={180}
          />
        ),
        copyValue: valueText,
      }}
    >
      {summarizeJsonValue(value, maxLength)}
    </ReferenceTag>
  )
}
