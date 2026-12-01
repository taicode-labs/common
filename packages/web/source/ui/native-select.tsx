import * as React from "react"

import { mergeClassNames } from "../utils/merge-class-names/index.js"
import { ChevronDownIcon } from "lucide-react"

type NativeSelectProps = Omit<React.ComponentProps<"select">, "size"> & {
  size?: "sm" | "default"
}

function NativeSelect(params: NativeSelectProps) {
  const {
  className,
  size = "default",
  ...props
} = params
  return (
    <div
      className={mergeClassNames(
        "group/native-select relative w-fit has-[select:disabled]:opacity-50",
        className
      )}
      data-slot="native-select-wrapper"
      data-size={size}
    >
      <select
        data-slot="native-select"
        data-size={size}
        className="border-input bg-card placeholder:text-muted-foreground selection:bg-primary selection:text-primary-foreground hover:border-border focus-visible:border-primary focus-visible:ring-ring/30 aria-invalid:border-destructive dark:aria-invalid:border-destructive/50 h-(--control-md) w-full min-w-0 appearance-none rounded-(--radius-ui-md) border py-1 pr-8 pl-3 text-ui-sm shadow-(--shadow-control) transition-[color,box-shadow,background-color,border-color] duration-(--motion-fast) outline-none select-none focus-visible:ring-2 aria-invalid:ring-2 data-[size=sm]:h-(--control-sm) disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50"
        {...props}
      />
      <ChevronDownIcon className="text-muted-foreground top-1/2 right-2.5 size-4 -translate-y-1/2 pointer-events-none absolute select-none" aria-hidden="true" data-slot="native-select-icon" />
    </div>
  )
}

function NativeSelectOption(params: React.ComponentProps<"option">) {
  const { ...props } = params
  return <option data-slot="native-select-option" {...props} />
}

function NativeSelectOptGroup(params: React.ComponentProps<"optgroup">) {
  const {
  className,
  ...props
} = params
  return (
    <optgroup
      data-slot="native-select-optgroup"
      className={mergeClassNames(className)}
      {...props}
    />
  )
}

export { NativeSelect, NativeSelectOptGroup, NativeSelectOption }
