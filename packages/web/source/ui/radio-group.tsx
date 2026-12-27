import * as React from 'react'
import { RadioGroup as RadioGroupPrimitive } from 'radix-ui'
import { CircleIcon } from 'lucide-react'

import { mergeClassNames } from '../utils/merge-class-names/index.js'

function RadioGroup(params: React.ComponentProps<typeof RadioGroupPrimitive.Root>) {
  const { className, ...props } = params
  return <RadioGroupPrimitive.Root data-slot="radio-group" className={mergeClassNames('grid gap-3 w-full', className)} {...props} />
}

function RadioGroupItem(params: React.ComponentProps<typeof RadioGroupPrimitive.Item>) {
  const { className, ...props } = params
  return (
    <RadioGroupPrimitive.Item
      data-slot="radio-group-item"
      className={mergeClassNames(
        'border-input bg-card text-primary dark:bg-input/30 focus-visible:border-primary focus-visible:ring-ring/30 aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive dark:aria-invalid:border-destructive/50 flex size-4 rounded-full focus-visible:ring-2 aria-invalid:ring-2 group/radio-group-item peer relative aspect-square shrink-0 border outline-none transition-[background-color,border-color,box-shadow] duration-(--motion-fast) ease-(--ease-standard) after:absolute after:-inset-x-3 after:-inset-y-2 disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      {...props}
    >
      <RadioGroupPrimitive.Indicator data-slot="radio-group-indicator" className="group-aria-invalid/radio-group-item:text-destructive text-primary flex size-4 items-center justify-center data-[state=checked]:animate-in data-[state=checked]:fade-in-0 data-[state=checked]:zoom-in-50 duration-(--motion-fast) ease-(--ease-standard) motion-reduce:animate-none">
        <CircleIcon className="absolute top-1/2 left-1/2 size-2 -translate-x-1/2 -translate-y-1/2 fill-current" />
      </RadioGroupPrimitive.Indicator>
    </RadioGroupPrimitive.Item>
  )
}

export { RadioGroup, RadioGroupItem }
