import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'

import { useTranslate } from '../../core/builtin/i18n/use-translate.js'
import { ReferenceTag, type ReferenceTagDetailField } from '../reference-tag/index.js'
import { toShortId } from '@taicode/common-base/short-id'

const messages = {
  'zh-CN': { loading: '加载中…', copy: '复制' },
  'en-US': { loading: 'Loading…', copy: 'Copy' },
}

/**
 * 按 ID 解析实体的可读名称。
 *
 * 加载中或查不到时回退到短 ID；调用方只提供「怎么查」和「怎么取名字」。
 */
export function useEntityDisplayName<T>(
  id: string,
  load: (id: string) => Promise<T | null>,
  display: (profile: T) => string | undefined,
): string {
  const [state, setState] = useState<{ readonly id: string; readonly name: string | undefined }>()
  const loadRef = useRef(load)
  const displayRef = useRef(display)
  useEffect(() => {
    loadRef.current = load
    displayRef.current = display
  }, [display, load])

  useEffect(() => {
    if (!id) return
    let active = true
    void loadRef.current(id).then((profile) => {
      if (!active) return
      setState({ id, name: profile === null ? undefined : displayRef.current(profile) })
    }).catch(() => {
      if (active) setState({ id, name: undefined })
    })
    return () => { active = false }
  }, [id])

  return state?.id === id && state.name ? state.name : (id ? toShortId(id) : '')
}

export interface EntityReferenceProps<T> {
  readonly id: string
  /** 打开前可先展示的名称（例如列表里已经拿到的用户名） */
  readonly label?: ReactNode
  readonly toneKey?: string
  /** 打开详情时加载实体档案 */
  readonly load?: (id: string) => Promise<T | null>
  /** 详情标题；缺省用 label / id */
  readonly title?: (profile: T | null) => ReactNode
  /** 详情副标题（口径说明）；缺省不展示 */
  readonly description?: (profile: T | null) => ReactNode
  /** 详情字段；缺省只展示原始 ID */
  readonly fields?: (profile: T | null) => readonly ReferenceTagDetailField[]
  /** 详情底部左侧动作（例如「管理用户」跳转） */
  readonly leadingActions?: ReactNode
  readonly onOpenChange?: (open: boolean) => void
  readonly className?: string
}

/**
 * 实体引用：默认展示可读名称，点击后加载并展示档案，原始 ID 始终可复制。
 */
export function EntityReference<T>(props: EntityReferenceProps<T>) {
  const { id, label, toneKey, load, title, description, fields, leadingActions, onOpenChange, className } = props
  const t = useTranslate(messages)
  const [profile, setProfile] = useState<T | null | undefined>(undefined)
  const [loading, setLoading] = useState(false)

  const handleOpenChange = useCallback((open: boolean) => {
    onOpenChange?.(open)
    if (!open || load === undefined || profile !== undefined || loading) return
    setLoading(true)
    void load(id)
      .then(result => setProfile(result))
      .catch(() => setProfile(null))
      .finally(() => setLoading(false))
  }, [id, load, loading, onOpenChange, profile])

  const detailFields: readonly ReferenceTagDetailField[] = loading
    ? [{ label: t('loading'), value: '…' }]
    : fields?.(profile ?? null) ?? []

  return (
    <ReferenceTag
      mono
      truncate
      toneKey={toneKey ?? id}
      className={className}
      onOpenChange={handleOpenChange}
      detail={{
        title: title?.(profile ?? null) ?? label ?? toShortId(id),
        description: description?.(profile ?? null),
        fields: detailFields,
        copyValue: id,
        copyLabel: t('copy'),
        leadingActions,
      }}
    >
      {label ?? toShortId(id)}
    </ReferenceTag>
  )
}
