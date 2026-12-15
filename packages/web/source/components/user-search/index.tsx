import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { SearchIcon } from 'lucide-react'

import { useTranslate } from '../../core/builtin/i18n/use-translate.js'
import { ErrorDetails } from '../error-details/index.js'
import { Input } from '../../ui/input.js'
import { useDebouncedCallback, DEFAULT_DEBOUNCE_MS } from '../../hooks/use-debounced-callback/index.js'
import { mergeClassNames } from '../../utils/merge-class-names/index.js'
import { toShortId } from '@taicode/common-base/short-id'

const messages = {
  'zh-CN': {
    placeholder: '搜索用户名、昵称、ID、组织、备注等',
    title: '搜索用户',
    loading: '加载中…',
    empty: '没有找到匹配的用户',
  },
  'en-US': {
    placeholder: 'Search username, nickname, ID, organization, notes...',
    title: 'Search users',
    loading: 'Loading…',
    empty: 'No matching users',
  },
}

export interface UserSearchItem {
  readonly id: string
  readonly username: string
  readonly nickname?: string
  readonly avatar?: string
}

export interface UserSearchProps<T extends UserSearchItem> {
  /** 远端 / 本地用户搜索，返回空数组表示无结果 */
  readonly search: (query: string) => Promise<readonly T[]>
  readonly onSelect?: (user: T) => void
  readonly placeholder?: string
  readonly className?: string
  readonly autoFocus?: boolean
  /** 首次打开时用空字符串查询一次，默认 false */
  readonly loadOnMount?: boolean
  readonly debounceMs?: number
  readonly renderItem?: (user: T) => ReactNode
}

/**
 * 通用用户搜索：本地草稿 + 3 秒防抖 + 错误详情 + 统一行样式。
 *
 * 业务只需要提供 `search` 适配器，不再各写一套输入、空态和错误处理。
 */
export function UserSearch<T extends UserSearchItem>(props: UserSearchProps<T>) {
  const {
    search,
    onSelect,
    placeholder,
    className,
    autoFocus = false,
    loadOnMount = false,
    debounceMs = DEFAULT_DEBOUNCE_MS,
    renderItem,
  } = props
  const t = useTranslate(messages)
  const [query, setQuery] = useState('')
  const [users, setUsers] = useState<readonly T[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<unknown>(null)

  const runSearch = (next: string) => {
    setLoading(true)
    setError(null)
    void search(next)
      .then(result => setUsers(result))
      .catch((reason: unknown) => {
        setUsers([])
        setError(reason)
      })
      .finally(() => setLoading(false))
  }

  const debounced = useDebouncedCallback(runSearch, debounceMs)

  useEffect(() => {
    const initialSearch = loadOnMount
      ? window.setTimeout(() => runSearch(''), 0)
      : undefined
    return () => {
      if (initialSearch !== undefined) window.clearTimeout(initialSearch)
      debounced.cancel()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div className={mergeClassNames('min-w-0 space-y-2', className)}>
      <div className="relative">
        <SearchIcon className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <Input
          autoFocus={autoFocus}
          value={query}
          className="pl-8"
          placeholder={placeholder ?? t('placeholder')}
          onChange={(event) => {
            const next = event.target.value
            setQuery(next)
            debounced.run(next)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              debounced.cancel()
              runSearch(query)
            }
          }}
        />
      </div>

      {error !== null && <ErrorDetails error={error} title={t('title')} />}

      <div className="min-h-24 max-h-72 overflow-y-auto rounded-(--radius-ui-md) ring-1 ring-(--cf-line-overlay)">
        {loading && (
          <p className="px-3 py-6 text-center text-ui-sm text-muted-foreground">{t('loading')}</p>
        )}
        {!loading && users.length === 0 && (
          <p className="px-3 py-6 text-center text-ui-sm text-muted-foreground">{t('empty')}</p>
        )}
        {!loading && users.map((user) => (
          <button
            key={user.id}
            type="button"
            onClick={() => onSelect?.(user)}
            className="flex w-full items-center gap-2.5 px-3 py-2 text-left transition-colors hover:bg-(--cf-surface-recessed) focus-visible:bg-(--cf-surface-recessed) focus-visible:outline-none"
          >
            {renderItem?.(user) ?? (
              <>
                <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-(--cf-surface-fill) text-ui-xs font-medium uppercase">
                  {(user.username || user.nickname || user.id).slice(0, 1)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-ui-sm font-medium">{user.username || user.nickname || toShortId(user.id)}</span>
                  <span className="block truncate text-ui-xs text-muted-foreground">
                    {user.nickname && user.nickname !== user.username ? `${user.nickname} · ` : ''}
                    {toShortId(user.id)}
                  </span>
                </span>
              </>
            )}
          </button>
        ))}
      </div>
    </div>
  )
}
