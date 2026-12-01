import * as React from 'react'
import {
  AlertCircleIcon,
  BracesIcon,
  CheckCircle2Icon,
  Minimize2Icon,
  SparklesIcon,
} from 'lucide-react'

import { mergeClassNames } from '../../utils/merge-class-names/index.js'
import { Button } from '../../ui/button.js'

type JsonSchemaIssue = {
  readonly message: string
  readonly line?: number
  readonly column?: number
}

type JsonSchemaParseResult =
  | { readonly value: Record<string, unknown>; readonly issue: null }
  | { readonly value: null; readonly issue: JsonSchemaIssue }

export interface JsonSchemaEditorProps {
  readonly value: string
  readonly onChange: (value: string) => void
  readonly onBlur?: () => void
  readonly id?: string
  readonly name?: string
  readonly disabled?: boolean
  readonly placeholder?: string
  readonly className?: string
  readonly minHeight?: number
  readonly 'aria-describedby'?: string
  readonly 'aria-invalid'?: boolean
}

function positionFromError(message: string, source: string): Pick<JsonSchemaIssue, 'line' | 'column'> {
  const lineColumn = message.match(/line\s+(\d+)\s+column\s+(\d+)/i)
  if (lineColumn) {
    return { line: Number(lineColumn[1]), column: Number(lineColumn[2]) }
  }

  const position = message.match(/position\s+(\d+)/i)
  if (!position) return {}

  const offset = Math.min(Number(position[1]), source.length)
  const before = source.slice(0, offset)
  const lines = before.split('\n')
  return { line: lines.length, column: lines[lines.length - 1].length + 1 }
}

function parseSchema(source: string): JsonSchemaParseResult {
  if (!source.trim()) return { value: {}, issue: null }

  let parsed: unknown
  try {
    parsed = JSON.parse(source)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return {
      value: null,
      issue: {
        message: friendlyJsonError(message),
        ...positionFromError(message, source),
      },
    }
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return {
      value: null,
      issue: { message: 'Schema 根节点必须是一个 JSON 对象（Object）' },
    }
  }

  return { value: parsed as Record<string, unknown>, issue: null }
}

function friendlyJsonError(message: string): string {
  if (/double-quoted property name|property name/i.test(message)) return '属性名必须使用双引号'
  if (/unexpected end|unterminated/i.test(message)) return 'JSON 内容尚未闭合'
  if (/expected ','|after property value/i.test(message)) return '属性值后需要逗号或右花括号'
  if (/expected ':'|after property key/i.test(message)) return '属性名后需要冒号'
  if (/unexpected token|unexpected character/i.test(message)) return '存在无法解析的字符'
  return message.replace(/\s*in JSON at position \d+.*$/i, '')
}

/**
 * 可复用的 JSON Schema 编辑器：格式校验、错误定位、格式化与压缩。
 * 组件保持字符串受控，具体业务只负责提交 JSON 字符串。
 */
export function JsonSchemaEditor(props: JsonSchemaEditorProps) {
  const {
    value,
    onChange,
    onBlur,
    id,
    name,
    disabled,
    placeholder,
    className,
    minHeight = 188,
    'aria-describedby': ariaDescribedBy,
    'aria-invalid': ariaInvalid,
  } = props
  const gutterRef = React.useRef<HTMLDivElement>(null)
  const parseResult = React.useMemo(() => parseSchema(value), [value])
  const invalid = Boolean(parseResult.issue) || Boolean(ariaInvalid)
  const lineCount = Math.max(value.split('\n').length, 1)

  const runTransform = (mode: 'format' | 'compact') => {
    if (!parseResult.value) return
    onChange(
      mode === 'format'
        ? JSON.stringify(parseResult.value, null, 2)
        : JSON.stringify(parseResult.value),
    )
  }

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== 'Tab' || event.metaKey || event.ctrlKey || event.altKey) return

    event.preventDefault()
    const target = event.currentTarget
    const start = target.selectionStart
    const end = target.selectionEnd
    const next = `${value.slice(0, start)}  ${value.slice(end)}`
    onChange(next)
    requestAnimationFrame(() => {
      target.selectionStart = start + 2
      target.selectionEnd = start + 2
    })
  }

  return (
    <div
      data-slot="json-schema-editor"
      data-invalid={invalid ? '' : undefined}
      className={mergeClassNames(
        'overflow-hidden rounded-(--radius-ui-md) bg-card ring-1 transition-shadow duration-(--motion-fast) ring-(--cf-line-overlay) focus-within:ring-2 focus-within:ring-ring',
        invalid && 'ring-(--destructive) focus-within:ring-(--destructive)',
        disabled && 'cursor-not-allowed opacity-60',
        className,
      )}
    >
      <div className="flex h-10 items-center justify-between gap-2 border-b border-border bg-(--cf-surface-recessed) px-2 pl-3">
        <span className="flex min-w-0 items-center gap-2 text-ui-xs font-medium text-muted-foreground">
          <BracesIcon className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">JSON Schema</span>
          <span className="hidden text-ui-2xs font-normal text-muted-foreground/75 sm:inline">Object</span>
        </span>
        <span className="flex shrink-0 items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={disabled || Boolean(parseResult.issue)}
            onClick={() => runTransform('format')}
            title="格式化 JSON"
          >
            <SparklesIcon />
            格式化
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            disabled={disabled || Boolean(parseResult.issue)}
            onClick={() => runTransform('compact')}
            aria-label="压缩 JSON"
            title="压缩 JSON"
          >
            <Minimize2Icon />
          </Button>
        </span>
      </div>

      <div className="relative flex" style={{ minHeight }}>
        <div
          ref={gutterRef}
          aria-hidden="true"
          className="pointer-events-none w-10 shrink-0 select-none overflow-hidden border-r border-border bg-(--cf-surface-recessed)/55 py-3 text-right font-mono text-ui-xs leading-5 text-muted-foreground/55"
        >
          {Array.from({ length: lineCount }, (_, index) => (
            <div key={index} className="pr-2">{index + 1}</div>
          ))}
        </div>
        <textarea
          id={id}
          name={name}
          value={value}
          onChange={event => onChange(event.target.value)}
          onBlur={onBlur}
          onKeyDown={handleKeyDown}
          onScroll={event => {
            if (gutterRef.current) gutterRef.current.scrollTop = event.currentTarget.scrollTop
          }}
          disabled={disabled}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          placeholder={placeholder}
          aria-describedby={ariaDescribedBy}
          aria-invalid={invalid ? true : undefined}
          className="min-h-full w-full resize-y bg-transparent px-3 py-3 font-mono text-ui-sm leading-5 text-foreground outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed"
          style={{ minHeight }}
        />
      </div>

      <div
        className={mergeClassNames(
          'flex min-h-8 items-center gap-2 border-t border-border px-3 py-1.5 text-ui-xs',
          invalid ? 'bg-destructive/5 text-destructive' : 'bg-(--cf-surface-elevated) text-muted-foreground',
        )}
        role={invalid ? 'alert' : 'status'}
      >
        {parseResult.issue ? (
          <>
            <AlertCircleIcon className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate">
              {parseResult.issue.message}
              {parseResult.issue.line ? `（第 ${parseResult.issue.line} 行，第 ${parseResult.issue.column} 列）` : ''}
            </span>
          </>
        ) : (
          <>
            <CheckCircle2Icon className="size-3.5 shrink-0 text-[var(--success)]" aria-hidden="true" />
            <span className="min-w-0 flex-1">JSON 有效 · 根节点 Object</span>
            <span className="shrink-0 tabular-nums">{value.length} 字符</span>
          </>
        )}
      </div>
    </div>
  )
}

/** 校验并返回可提交的 JSON 对象；非法时返回 null。 */
export function parseJsonSchema(source: string): Record<string, unknown> | null {
  return parseSchema(source).value
}
