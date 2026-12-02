import * as React from "react"

import { mergeClassNames } from "../utils/merge-class-names/index.js"

interface TableProps extends React.ComponentProps<"table"> {
  /** 横向滚动容器的样式，用于统一滚动条与粘性列背景 */
  containerClassName?: string
}

function Table(params: TableProps) {
  const { className, containerClassName, ...props } = params
  return (
    <div
      data-slot="table-container"
      className={mergeClassNames("relative w-full overflow-x-auto", containerClassName)}
    >
      <table
        data-slot="table"
        className={mergeClassNames("w-full caption-bottom text-ui-md", className)}
        {...props}
      />
    </div>
  )
}

function TableHeader(params: React.ComponentProps<"thead">) {
  const { className, ...props } = params
  return (
    <thead
      data-slot="table-header"
      className={mergeClassNames("[&_tr]:border-0 [&_tr:hover]:bg-transparent", className)}
      {...props}
    />
  )
}

function TableBody(params: React.ComponentProps<"tbody">) {
  const { className, ...props } = params
  return (
    <tbody
      data-slot="table-body"
      className={mergeClassNames("[&_tr:last-child]:border-0", className)}
      {...props}
    />
  )
}

function TableFooter(params: React.ComponentProps<"tfoot">) {
  const { className, ...props } = params
  return (
    <tfoot
      data-slot="table-footer"
      className={mergeClassNames("bg-muted/50 border-t font-medium [&>tr]:last:border-b-0", className)}
      {...props}
    />
  )
}

function TableRow(params: React.ComponentProps<"tr">) {
  const { className, ...props } = params
  return (
    <tr
      data-slot="table-row"
      className={mergeClassNames("hover:bg-(--cf-surface-recessed) data-[state=selected]:bg-muted border-0 transition-colors", className)}
      {...props}
    />
  )
}

function TableHead(params: React.ComponentProps<"th">) {
  const { className, ...props } = params
  return (
    <th
      data-slot="table-head"
      className={mergeClassNames("text-muted-foreground sticky top-0 z-10 h-11 bg-background px-4 py-2 text-left align-middle text-ui-sm leading-[15px] font-medium whitespace-nowrap [&:has([role=checkbox])]:pr-0", className)}
      {...props}
    />
  )
}

function TableCell(params: React.ComponentProps<"td">) {
  const { className, ...props } = params
  return (
    <td
      data-slot="table-cell"
      className={mergeClassNames("h-11 px-4 py-2 align-middle text-ui-md leading-[21px] whitespace-nowrap [&:has([role=checkbox])]:pr-0", className)}
      {...props}
    />
  )
}

function TableCaption(params: React.ComponentProps<"caption">) {
  const {
  className,
  ...props
} = params
  return (
    <caption
      data-slot="table-caption"
      className={mergeClassNames("text-muted-foreground mt-4 text-sm", className)}
      {...props}
    />
  )
}

export {
  Table,
  TableHeader,
  TableBody,
  TableFooter,
  TableHead,
  TableRow,
  TableCell,
  TableCaption,
}
