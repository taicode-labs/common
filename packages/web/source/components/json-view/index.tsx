import 'jsoneditor/dist/jsoneditor.css'

import JSONEditor from 'jsoneditor'
import { observer } from 'mobx-react-lite'
import { useEffect, useRef } from 'react'
import { mergeClassNames } from '../../utils/merge-class-names/index.js'

type JSONEditorOptions = import('jsoneditor').JSONEditorOptions

/**
 * JSONEditor 实例的结构化类型（避免 CJS 默认导出的类型解析问题）
 */
interface JSONEditorInstanceLike {
  get: () => unknown
  set: (json: unknown) => void
  destroy: () => void
}

export interface JsonViewProps {
  value?: unknown
  onChange?: (value: unknown) => void
  readonly?: boolean
  className?: string
}

export const JsonView = observer((props: JsonViewProps) => {
  const { value, onChange, readonly = false, className } = props
  const containerRef = useRef<HTMLDivElement>(null)
  const editorRef = useRef<JSONEditorInstanceLike | null>(null)

  useEffect(() => {
    if (!containerRef.current) return

    const options: JSONEditorOptions = {
      mode: 'code',
      modes: readonly ? ['view', 'code'] : ['tree', 'code', 'form', 'view'],
      onChange: () => {
        if (onChange && editorRef.current && !readonly) {
          try {
            const json = editorRef.current.get()
            onChange(json)
          } catch (error) {
            console.error('Invalid JSON', error)
          }
        }
      },
    }

    const EditorCtor = JSONEditor as unknown as new (container: HTMLElement, options?: JSONEditorOptions) => JSONEditorInstanceLike
    editorRef.current = new EditorCtor(containerRef.current, options)
    editorRef.current.set(value || {})

    return () => {
      editorRef.current?.destroy()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (editorRef.current) {
      try {
        const currentValue = editorRef.current.get()
        if (JSON.stringify(currentValue) !== JSON.stringify(value)) {
          editorRef.current.set(value || {})
        }
      } catch {
        editorRef.current.set(value || {})
      }
    }
  }, [value])

  return <div ref={containerRef} className={mergeClassNames('h-96 w-full', className)} />
})
