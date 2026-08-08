"use client"

import { useMemo } from "react"
import { cva, type VariantProps } from "class-variance-authority"

import { mergeClassNames } from "../utils/merge-class-names/index.js"
import { Label } from "./label.js"
import { Separator } from "./separator.js"

type FieldErrorParams = {
  errors?: Array<{ message?: string } | undefined>
}

type FieldLegendParams = { variant?: "legend" | "label" }

type FieldSeparatorParams = {
  children?: React.ReactNode
}

function FieldSet(params: React.ComponentProps<"fieldset">) {
  const { className, ...props } = params
  return (
    <fieldset
      data-slot="field-set"
      className={mergeClassNames("gap-6 has-[>[data-slot=checkbox-group]]:gap-3 has-[>[data-slot=radio-group]]:gap-3 flex flex-col", className)}
      {...props}
    />
  )
}

function FieldLegend(params: React.ComponentProps<"legend"> & FieldLegendParams) {
  const {
  className,
  variant = "legend",
  ...props
} = params
  return (
    <legend
      data-slot="field-legend"
      data-variant={variant}
      className={mergeClassNames("mb-3 font-medium data-[variant=label]:text-sm data-[variant=legend]:text-base", className)}
      {...props}
    />
  )
}

function FieldGroup(params: React.ComponentProps<"div">) {
  const { className, ...props } = params
  return (
    <div
      data-slot="field-group"
      className={mergeClassNames(
        "gap-7 data-[slot=checkbox-group]:gap-3 [&>[data-slot=field-group]]:gap-4 group/field-group @container/field-group flex w-full flex-col",
        className
      )}
      {...props}
    />
  )
}

const fieldVariants = cva("data-[invalid=true]:text-destructive gap-3 group/field flex w-full", {
  variants: {
    orientation: {
      vertical:
        "flex-col [&>*]:w-full [&>.sr-only]:w-auto",
      horizontal:
        "flex-row items-center [&>[data-slot=field-label]]:flex-auto has-[>[data-slot=field-content]]:items-start has-[>[data-slot=field-content]]:[&>[role=checkbox],[role=radio]]:mt-px",
      responsive:
        "flex-col [&>*]:w-full [&>.sr-only]:w-auto @md/field-group:flex-row @md/field-group:items-center @md/field-group:[&>*]:w-auto @md/field-group:[&>[data-slot=field-label]]:flex-auto @md/field-group:has-[>[data-slot=field-content]]:items-start @md/field-group:has-[>[data-slot=field-content]]:[&>[role=checkbox],[role=radio]]:mt-px",
    },
  },
  defaultVariants: {
    orientation: "vertical",
  },
})

function Field(params: React.ComponentProps<"div"> & VariantProps<typeof fieldVariants>) {
  const {
  className,
  orientation = "vertical",
  ...props
} = params
  return (
    <div
      role="group"
      data-slot="field"
      data-orientation={orientation}
      className={mergeClassNames(fieldVariants({ orientation }), className)}
      {...props}
    />
  )
}

function FieldContent(params: React.ComponentProps<"div">) {
  const { className, ...props } = params
  return (
    <div
      data-slot="field-content"
      className={mergeClassNames(
        "gap-1 group/field-content flex flex-1 flex-col leading-snug",
        className
      )}
      {...props}
    />
  )
}

function FieldLabel(params: React.ComponentProps<typeof Label>) {
  const {
  className,
  ...props
} = params
  return (
    <Label
      data-slot="field-label"
      className={mergeClassNames(
        "has-data-checked:bg-primary/5 has-data-checked:border-primary/30 dark:has-data-checked:border-primary/20 dark:has-data-checked:bg-primary/10 gap-2 group-data-[disabled=true]/field:opacity-50 has-[>[data-slot=field]]:rounded-md has-[>[data-slot=field]]:border [&>*]:data-[slot=field]:p-3 group/field-label peer/field-label flex w-fit leading-snug",
        "has-[>[data-slot=field]]:w-full has-[>[data-slot=field]]:flex-col",
        className
      )}
      {...props}
    />
  )
}

function FieldTitle(params: React.ComponentProps<"div">) {
  const { className, ...props } = params
  return (
    <div
      data-slot="field-label"
      className={mergeClassNames(
        "gap-2 text-sm font-medium group-data-[disabled=true]/field:opacity-50 flex w-fit items-center leading-snug",
        className
      )}
      {...props}
    />
  )
}

function FieldDescription(params: React.ComponentProps<"p">) {
  const { className, ...props } = params
  return (
    <p
      data-slot="field-description"
      className={mergeClassNames(
        "text-muted-foreground text-left text-sm [[data-variant=legend]+&]:-mt-1.5 leading-normal font-normal group-has-[[data-orientation=horizontal]]/field:text-balance",
        "last:mt-0 nth-last-2:-mt-1",
        "[&>a:hover]:text-primary [&>a]:underline [&>a]:underline-offset-4",
        className
      )}
      {...props}
    />
  )
}

function FieldSeparator(params: React.ComponentProps<"div"> & FieldSeparatorParams) {
  const {
  children,
  className,
  ...props
} = params
  return (
    <div
      data-slot="field-separator"
      data-content={!!children}
      className={mergeClassNames("-my-2 h-5 text-sm group-data-[variant=outline]/field-group:-mb-2 relative", className)}
      {...props}
    >
      <Separator className="absolute inset-0 top-1/2" />
      {children && (
        <span
          className="text-muted-foreground px-2 bg-background relative mx-auto block w-fit"
          data-slot="field-separator-content"
        >
          {children}
        </span>
      )}
    </div>
  )
}

function FieldError(params: React.ComponentProps<"div"> & FieldErrorParams) {
  const {
  className,
  children,
  errors,
  ...props
} = params
  const content = useMemo(() => {
    if (children) {
      return children
    }

    if (!errors?.length) {
      return null
    }

    const uniqueErrors = [
      ...new Map(errors.map((error) => [error?.message, error])).values(),
    ]

    if (uniqueErrors?.length == 1) {
      return uniqueErrors[0]?.message
    }

    return (
      <ul className="ml-4 flex list-disc flex-col gap-1">
        {uniqueErrors.map(
          (error, index) =>
            error?.message && <li key={index}>{error.message}</li>
        )}
      </ul>
    )
  }, [children, errors])

  if (!content) {
    return null
  }

  return (
    <div
      role="alert"
      data-slot="field-error"
      className={mergeClassNames("text-destructive text-sm font-normal", className)}
      {...props}
    >
      {content}
    </div>
  )
}

// 命名空间导出
const FieldNamespace = Object.assign(Field, {
  Label: FieldLabel,
  Description: FieldDescription,
  Error: FieldError,
  Group: FieldGroup,
  Legend: FieldLegend,
  Separator: FieldSeparator,
  Set: FieldSet,
  Content: FieldContent,
  Title: FieldTitle,
})

export {
  FieldNamespace as Field,
  FieldLabel,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLegend,
  FieldSeparator,
  FieldSet,
  FieldContent,
  FieldTitle,
}
