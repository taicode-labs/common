import * as React from "react"

import { mergeClassNames } from "../utils/merge-class-names/index.js"

function Table(params: React.ComponentProps<"table">) {
  const { className, ...props } = params
  return (
    <div data-slot="table-container" className="relative w-full overflow-x-auto">
      <table
        data-slot="table"
        className={mergeClassNames("w-full caption-bottom text-[13px]", className)}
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
      className={mergeClassNames("[&_tr]:border-b", className)}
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
      className={mergeClassNames("hover:bg-muted/40 data-[state=selected]:bg-muted border-b transition-colors", className)}
      {...props}
    />
  )
}

function TableHead(params: React.ComponentProps<"th">) {
  const { className, ...props } = params
  return (
    <th
      data-slot="table-head"
      className={mergeClassNames("text-muted-foreground h-9 px-2 text-left align-middle text-[11px] font-medium tracking-wide whitespace-nowrap [&:has([role=checkbox])]:pr-0", className)}
      {...props}
    />
  )
}

function TableCell(params: React.ComponentProps<"td">) {
  const { className, ...props } = params
  return (
    <td
      data-slot="table-cell"
      className={mergeClassNames("px-2 py-2.5 align-middle text-[13px] whitespace-nowrap [&:has([role=checkbox])]:pr-0", className)}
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
