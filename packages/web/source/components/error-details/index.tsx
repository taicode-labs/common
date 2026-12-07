import { useState, type ReactNode } from 'react'
import { AlertTriangleIcon, BracesIcon } from 'lucide-react'

import { Button } from '../../ui/button.js'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../ui/dialog.js'
import { useTranslate } from '../../core/builtin/i18n/use-translate.js'
import { mergeClassNames } from '../../utils/merge-class-names/index.js'
import { JsonView } from '../json-view/index.js'

const messages = {
  'zh-CN': {
    fallback_message: '请求失败，请稍后重试。',
    default_title: '请求失败',
    view_details: '查看错误详情',
    technical_description: '技术详情用于排查接口、鉴权或数据问题；不会改变当前页面状态。',
    close: '关闭',
  },
  'en-US': {
    fallback_message: 'The request failed. Please try again.',
    default_title: 'Request failed',
    view_details: 'View error details',
    technical_description: 'Technical details help diagnose API, authentication, or data issues. They do not change the current page state.',
    close: 'Close',
  },
} as const

export interface ErrorDetailsProps {
  /** 原始错误对象；不要提前转成字符串，否则弹窗里会丢失 type / context / stack */
  readonly error: unknown
  readonly title?: string
  readonly description?: string
  readonly action?: ReactNode
  readonly className?: string
}

interface ErrorShape {
  readonly name?: unknown
  readonly message?: unknown
  readonly stack?: unknown
  readonly type?: unknown
  readonly context?: unknown
  readonly cause?: unknown
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function errorMessage(error: unknown, fallback: string): string {
  if (isRecord(error) && typeof error.message === 'string' && error.message.trim() !== '') {
    return error.message.trim()
  }
  if (typeof error === 'string' && error.trim() !== '') return error.trim()
  return fallback
}

function safeValue(value: unknown, seen: WeakSet<object>, depth: number): unknown {
  if (depth > 5) return '[Max depth reached]'
  if (value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return value
  }
  if (typeof value === 'bigint') return `${value}n`
  if (typeof value === 'function') return `[Function ${value.name || 'anonymous'}]`
  if (typeof value === 'symbol') return String(value)
  if (typeof value !== 'object') return String(value)
  if (seen.has(value)) return '[Circular]'

  seen.add(value)
  if (value instanceof Error) {
    const shape = value as Error & ErrorShape & Record<string, unknown>
    const ownProperties = Object.fromEntries(
      Object.entries(shape).filter(([key]) => !['name', 'message', 'stack', 'cause', 'type', 'context'].includes(key)),
    )
    return {
      name: shape.name,
      ...(shape.type === undefined ? {} : { type: shape.type }),
      message: shape.message,
      ...(shape.context === undefined ? {} : { context: safeValue(shape.context, seen, depth + 1) }),
      ...(shape.cause === undefined ? {} : { cause: safeValue(shape.cause, seen, depth + 1) }),
      ...(Object.keys(ownProperties).length === 0
        ? {}
        : { properties: safeValue(ownProperties, seen, depth + 1) }),
      ...(shape.stack === undefined ? {} : { stack: shape.stack }),
    }
  }

  if (Array.isArray(value)) {
    return value.map(item => safeValue(item, seen, depth + 1))
  }

  try {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, safeValue(item, seen, depth + 1)]),
    )
  } catch {
    return String(value)
  }
}

/** 把任意错误转成稳定的只读结构，循环引用和超深层级不会让详情弹窗再次崩掉。 */
export function serializeErrorForDetails(error: unknown): unknown {
  return safeValue(error, new WeakSet<object>(), 0)
}

/**
 * 面向操作界面的错误条。
 *
 * 摘要只占用一行，管理员需要排查时可点 `{...}` 查看类型、上下文、cause、stack。
 */
export function ErrorDetails(props: ErrorDetailsProps): ReactNode {
  const t = useTranslate(messages)
  const {
    error,
    title = t('default_title'),
    description,
    action,
    className,
  } = props
  const [open, setOpen] = useState(false)
  const message = errorMessage(error, t('fallback_message'))
  const serialized = serializeErrorForDetails(error)

  return (
    <>
      <div
        role="alert"
        className={mergeClassNames(
          'flex min-w-0 items-start gap-3 rounded-(--radius-ui-md) bg-(--cf-danger-soft) px-3.5 py-3 text-[var(--cf-danger)]',
          className,
        )}
      >
        <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="text-ui-sm font-medium text-foreground">{title}</p>
          <p className="mt-0.5 break-words text-ui-xs text-[var(--cf-danger)]">
            {description ?? message}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {action}
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="text-[var(--cf-danger)] hover:bg-[color-mix(in_oklab,var(--cf-danger)_12%,transparent)] hover:text-[var(--cf-danger)]"
            aria-label={t('view_details')}
            title={t('view_details')}
            onClick={() => setOpen(true)}
          >
            <BracesIcon aria-hidden="true" />
          </Button>
        </div>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>
              {t('technical_description')}
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3">
            <p className="break-words rounded-(--radius-ui-md) bg-(--cf-danger-soft) px-3 py-2 text-ui-sm text-[var(--cf-danger)]">
              {description ?? message}
            </p>
            <JsonView value={serialized} readonly minHeight={180} className="max-h-[52vh]" />
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>{t('close')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
