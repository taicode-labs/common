import type { ReactNode } from 'react'

import { ErrorDetails } from '../../components/error-details/index.js'
import { JsonView } from '../../components/json-view/index.js'
import { useTranslate } from '../../core/builtin/i18n/use-translate.js'
import {
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Label,
} from '../../ui/index.js'
import { systemConfigMessages } from './messages.js'
import type { ConfigTexts } from './types.js'
import type { UseConfigEditorResult } from './use-config-editor.js'

export interface SystemConfigEditorDialogProps<TValue> {
  readonly open: boolean
  readonly title: ReactNode
  readonly description?: ReactNode
  readonly editor: UseConfigEditorResult<TValue>
  readonly onClose: () => void
  /** 结构化字段；省略时只提供 JSON 编辑。 */
  readonly children?: ReactNode
  readonly texts?: Partial<ConfigTexts>
  readonly className?: string
}

/**
 * 系统配置项的统一编辑弹窗。
 *
 * 结构化字段由业务传入；弹窗自己负责「结构化 / JSON」切换、错误展示和保存按钮。
 * 保存成功会关闭弹窗，失败留在当前草稿。
 */
export function SystemConfigEditorDialog<TValue>(props: SystemConfigEditorDialogProps<TValue>) {
  const {
    open,
    title,
    description,
    editor,
    onClose,
    children,
    texts,
    className,
  } = props
  const t = useTranslate(systemConfigMessages)
  const structured = children !== undefined

  const handleOpenChange = (nextOpen: boolean): void => {
    if (nextOpen || editor.saving) return
    onClose()
  }

  const handleSave = async (): Promise<void> => {
    const success = await editor.save()
    if (success) onClose()
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className={className ?? 'sm:max-w-3xl'}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description ?? (texts?.editDescription ?? t('editDescription'))}</DialogDescription>
        </DialogHeader>

        <DialogBody className="space-y-4">
          {structured ? (
            <div className="flex items-center justify-between gap-3">
              <Label>{texts?.value ?? t('value')}</Label>
              <div className="flex items-center gap-1" role="group" aria-label={texts?.editMode ?? t('editMode')}>
                <Button
                  type="button"
                  variant={editor.mode === 'structured' ? 'secondary' : 'ghost'}
                  size="xs"
                  disabled={editor.saving}
                  onClick={() => editor.setMode('structured')}
                >
                  {texts?.structuredMode ?? t('structuredMode')}
                </Button>
                <Button
                  type="button"
                  variant={editor.mode === 'json' ? 'secondary' : 'ghost'}
                  size="xs"
                  disabled={editor.saving}
                  onClick={() => editor.setMode('json')}
                >
                  {texts?.jsonMode ?? t('jsonMode')}
                </Button>
              </div>
            </div>
          ) : null}

          {structured && editor.mode === 'structured' ? children : (
            <JsonView
              value={editor.draft}
              onTextChange={editor.setJsonText}
              onChange={value => editor.replace(value as TValue)}
              className="h-[min(34rem,60dvh)] min-h-64"
              minHeight={240}
            />
          )}

          {editor.error ? (
            <ErrorDetails error={editor.error} title={texts?.saveFailed ?? t('saveFailed')} />
          ) : null}
        </DialogBody>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={editor.saving}>
            {texts?.cancel ?? t('cancel')}
          </Button>
          <Button type="button" onClick={() => void handleSave()} disabled={editor.saving}>
            {editor.saving ? (texts?.saving ?? t('saving')) : (texts?.save ?? t('save'))}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
