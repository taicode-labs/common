import React, { useCallback, useContext, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'

import { LoadingButton } from '../../components/loading-button/index.js'
import { Button } from '../../components/ui/button.js'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog.js'
import { Input } from '../../components/ui/input.js'

type InputConfirmContextType = {
  resolve: (value: string) => Promise<unknown>
}

type InputForm = {
  value: string
}

const InputConfirmContext = React.createContext<InputConfirmContextType | null>(null)

interface InputConfirmProviderProps extends React.PropsWithChildren {
  /**
   * 标题文案
   */
  title?: string
  /**
   * 描述文案模板
   */
  description?: (value?: string) => string
  /**
   * 取消按钮文案
   */
  cancelText?: string
  /**
   * 确认按钮文案
   */
  confirmText?: string
}

export function InputConfirmProvider(props: InputConfirmProviderProps) {
  const {
    title = 'Confirm Action',
    description = (value) => `Type "${value}" to confirm`,
    cancelText = 'Cancel',
    confirmText = 'Confirm',
    children,
  } = props
  const [open, setOpen] = useState(false)
  const [value, setValue] = useState<string>()
  const rejectRef = useRef<((value: unknown) => void) | undefined>(undefined)
  const resolveRef = useRef<((value: unknown) => void) | undefined>(undefined)
  const form = useForm<InputForm>({ defaultValues: { value: '' } })

  const handleResolve = useCallback((value: string) => {
    if (rejectRef.current != null || resolveRef.current != null) {
      throw new Error('There are previous confirmations that are not completed')
    }
    const promise = new Promise((resolve, reject) => {
      resolveRef.current = resolve
      rejectRef.current = reject
      setValue(value)
      setOpen(true)
    })
    return promise
  }, [])

  const clearPromiseRef = () => {
    rejectRef.current = undefined
    resolveRef.current = undefined
  }

  const handleClose = () => {
    rejectRef.current?.(undefined)
    clearPromiseRef()
    form.reset()
    setOpen(false)
  }

  const handleTry = useCallback((formData: InputForm) => {
    if (formData.value === value) {
      resolveRef.current?.(undefined)
      clearPromiseRef()
      form.reset()
      setOpen(false)
    }
  }, [value, form])

  const onSubmit = useCallback(() => {
    form.handleSubmit(handleTry)()
  }, [form, handleTry])

  return (
    <InputConfirmContext.Provider value={{ resolve: handleResolve }}>
      <Dialog open={open} onOpenChange={(isOpen) => !isOpen && handleClose()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {title}
            </DialogTitle>
            <DialogDescription>
              {description(value)}
            </DialogDescription>
          </DialogHeader>
          <div className="py-4">
            <Input {...form.register('value', { validate: v => v === value })} />
          </div>
          <DialogFooter>
            <LoadingButton as={Button} variant="outline" onClick={handleClose}>
              {cancelText}
            </LoadingButton>
            <Button
              disabled={!form.formState.isValid}
              onClick={onSubmit}
            >
              {confirmText}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {children}
    </InputConfirmContext.Provider>
  )
}

// eslint-disable-next-line react-refresh/only-export-components
export function useInputConfirm() {
  const ctx = useContext(InputConfirmContext)
  if (ctx == null) throw new Error('InputConfirm context not found')

  return ctx
}
