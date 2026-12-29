import * as React from 'react'
import { useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { Slot } from 'radix-ui'

import { mergeClassNames } from '../utils/merge-class-names/index.js'
import { Button } from './button.js'
import { Input } from './input.js'
import { Separator } from './separator.js'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from './sheet.js'
import { Skeleton } from './skeleton.js'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from './tooltip.js'
import { useIsMobile } from '../hooks/use-is-mobile/index.js'
import { PanelLeftIcon } from 'lucide-react'

type SidebarGroupActionParams = { asChild?: boolean }

type SidebarGroupLabelParams = { asChild?: boolean }

type SidebarMenuActionParams = {
  asChild?: boolean
  showOnHover?: boolean
}

type SidebarMenuButtonParams = {
  asChild?: boolean
  isActive?: boolean
  tooltip?: string | React.ComponentProps<typeof TooltipContent>
}

type SidebarMenuSkeletonParams = {
  showIcon?: boolean
}

type SidebarMenuSubButtonParams = {
  asChild?: boolean
  size?: 'sm' | 'md'
  isActive?: boolean
}

type SidebarParams = {
  side?: 'left' | 'right'
  collapsible?: 'offcanvas' | 'icon' | 'none'
}

type SidebarProviderParams = {
  defaultOpen?: boolean
  open?: boolean
  onOpenChange?: (open: boolean) => void
}

const SIDEBAR_COOKIE_NAME = 'sidebar_state'
const SIDEBAR_COOKIE_MAX_AGE = 60 * 60 * 24 * 7
const SIDEBAR_WIDTH = 'var(--layout-sidebar-width)'
const SIDEBAR_WIDTH_MOBILE = 'var(--layout-sidebar-mobile-width)'
const SIDEBAR_WIDTH_ICON = 'var(--layout-sidebar-icon-width)'
const SIDEBAR_KEYBOARD_SHORTCUT = 'b'

type SidebarContextProps = {
  state: 'expanded' | 'collapsed'
  open: boolean
  setOpen: (open: boolean) => void
  openMobile: boolean
  setOpenMobile: (open: boolean) => void
  isMobile: boolean
  sidebarId: string
  toggleSidebar: () => void
}

const SidebarContext = React.createContext<SidebarContextProps | null>(null)

function useSidebar() {
  const context = useContext(SidebarContext)
  if (!context) {
    throw new Error('useSidebar must be used within a SidebarProvider.')
  }

  return context
}

function SidebarProvider(params: React.ComponentProps<'div'> & SidebarProviderParams) {
  const { defaultOpen = true, open: openProp, onOpenChange: setOpenProp, className, style, children, ...props } = params
  const isMobile = useIsMobile()
  const sidebarId = useId()
  const [openMobile, setOpenMobile] = useState(false)

  // This is the internal state of the sidebar.
  // We use openProp and setOpenProp for control from outside the component.
  const [_open, _setOpen] = useState(defaultOpen)
  const open = openProp ?? _open
  const setOpen = useCallback(
    (value: boolean | ((value: boolean) => boolean)) => {
      const openState = typeof value === 'function' ? value(open) : value
      if (setOpenProp) {
        setOpenProp(openState)
      } else {
        _setOpen(openState)
        // 受控时状态由外部持有（不进 cookie）；非受控时保留原有的 cookie 记忆。
        document.cookie = `${SIDEBAR_COOKIE_NAME}=${openState}; path=/; max-age=${SIDEBAR_COOKIE_MAX_AGE}`
      }
    },
    [setOpenProp, open],
  )

  // Helper to toggle the sidebar.
  const toggleSidebar = useCallback(() => {
    return isMobile ? setOpenMobile((open) => !open) : setOpen((open) => !open)
  }, [isMobile, setOpen, setOpenMobile])

  // Adds a keyboard shortcut to toggle the sidebar.
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === SIDEBAR_KEYBOARD_SHORTCUT && (event.metaKey || event.ctrlKey)) {
        event.preventDefault()
        toggleSidebar()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [toggleSidebar])

  // We add a state so that we can do data-state="expanded" or "collapsed".
  // This makes it easier to style the sidebar with Tailwind classes.
  const state = open ? 'expanded' : 'collapsed'

  const contextValue = useMemo<SidebarContextProps>(
    () => ({
      state,
      open,
      setOpen,
      isMobile,
      openMobile,
      setOpenMobile,
      sidebarId,
      toggleSidebar,
    }),
    [state, open, setOpen, isMobile, openMobile, setOpenMobile, sidebarId, toggleSidebar],
  )

  return (
    <SidebarContext.Provider value={contextValue}>
      <TooltipProvider delayDuration={0}>
        <div
          data-slot="sidebar-wrapper"
          style={
            {
              '--sidebar-width': SIDEBAR_WIDTH,
              '--sidebar-width-icon': SIDEBAR_WIDTH_ICON,
              ...style,
            } as React.CSSProperties
          }
          className={mergeClassNames('group/sidebar-wrapper bg-sidebar flex min-h-svh w-full', className)}
          {...props}
        >
          {children}
        </div>
      </TooltipProvider>
    </SidebarContext.Provider>
  )
}

function Sidebar(params: React.ComponentProps<'div'> & SidebarParams) {
  const {
    side = 'left',
    collapsible = 'offcanvas',
    className,
    children,
    dir,
    style,
    ...props
  } = params
  const { isMobile, state, openMobile, setOpenMobile, sidebarId } = useSidebar()
  const sidebarRef = useRef<HTMLDivElement>(null)
  const offcanvasCollapsed = collapsible === 'offcanvas' && state === 'collapsed'
  const translateX = offcanvasCollapsed
    ? (side === 'right' ? 'translateX(100%)' : 'translateX(-100%)')
    : 'translateX(0)'

  useEffect(() => {
    if (sidebarRef.current === null) return
    const element = sidebarRef.current as HTMLDivElement & { inert: boolean }
    // 只有完全移出视口的 offcanvas 收起态需要隔离焦点；
    // icon 收起态仍在视口内，保留内部 rail/菜单按钮可交互。
    element.inert = offcanvasCollapsed
  }, [offcanvasCollapsed])

  if (collapsible === 'none') {
    return (
      <div
        data-slot="sidebar"
        className={mergeClassNames('bg-sidebar text-sidebar-foreground flex h-full w-(--sidebar-width) flex-col border-r border-sidebar-border', className)}
        {...props}
      >
        {children}
      </div>
    )
  }

  if (isMobile) {
    return (
      <Sheet open={openMobile} onOpenChange={setOpenMobile} {...props}>
        <SheetContent
          id={sidebarId}
          dir={dir}
          data-sidebar="sidebar"
          data-slot="sidebar"
          data-mobile="true"
          className="bg-sidebar text-sidebar-foreground w-(--sidebar-width) border-r border-sidebar-border p-0 [&>button]:hidden"
          style={
            {
              '--sidebar-width': SIDEBAR_WIDTH_MOBILE,
            } as React.CSSProperties
          }
          side={side}
        >
          <SheetHeader className="sr-only">
            <SheetTitle>Sidebar</SheetTitle>
            <SheetDescription>Displays the mobile sidebar.</SheetDescription>
          </SheetHeader>
          <div className="flex h-full w-full flex-col">{children}</div>
        </SheetContent>
      </Sheet>
    )
  }

  return (
    <div
      id={sidebarId}
      ref={sidebarRef}
      aria-hidden={offcanvasCollapsed || undefined}
      className="group peer text-sidebar-foreground hidden md:block"
      data-state={state}
      data-collapsible={state === 'collapsed' ? collapsible : ''}
      data-side={side}
      data-slot="sidebar"
    >
      {/* This is what handles the sidebar gap on desktop */}
      <div
        data-slot="sidebar-gap"
        className={mergeClassNames(
          'relative w-(--sidebar-width) bg-transparent transition-[width] duration-(--motion-base) ease-(--ease-standard) motion-reduce:transition-none',
          'group-data-[collapsible=offcanvas]:w-0',
          'group-data-[side=right]:rotate-180',
          'group-data-[collapsible=icon]:w-(--sidebar-width-icon)',
        )}
      />
      <div
        data-slot="sidebar-container"
        data-side={side}
        style={{ ...style, transform: translateX }}
        className={mergeClassNames(
          'fixed inset-y-0 z-10 hidden h-svh w-(--sidebar-width) will-change-transform transition-[width,transform,border-color] duration-(--motion-base) ease-(--ease-standard) motion-reduce:transition-none data-[side=left]:left-0 data-[side=right]:right-0 md:flex',
          'group-data-[collapsible=icon]:w-(--sidebar-width-icon) group-data-[side=left]:border-r group-data-[side=right]:border-l',
          'group-data-[collapsible=offcanvas]:pointer-events-none group-data-[collapsible=offcanvas]:border-transparent',
          className,
        )}
        {...props}
      >
        <div
          data-sidebar="sidebar"
          data-slot="sidebar-inner"
          className="bg-sidebar flex size-full flex-col"
        >
          {children}
        </div>
      </div>
    </div>
  )
}

function SidebarTrigger(params: React.ComponentProps<typeof Button>) {
  const { className, onClick, ...props } = params
  const { isMobile, open, openMobile, sidebarId, toggleSidebar } = useSidebar()
  const expanded = isMobile ? openMobile : open

  return (
    <Button
      data-sidebar="trigger"
      data-slot="sidebar-trigger"
      data-state={expanded ? 'expanded' : 'collapsed'}
      type="button"
      variant="ghost"
      size="icon-sm"
      aria-controls={sidebarId}
      aria-expanded={expanded}
      aria-keyshortcuts="Control+B Meta+B"
      title={expanded ? 'Collapse sidebar' : 'Expand sidebar'}
      className={mergeClassNames(className)}
      onClick={(event) => {
        onClick?.(event)
        toggleSidebar()
      }}
      {...props}
    >
      <PanelLeftIcon />
      <span className="sr-only">{expanded ? 'Collapse sidebar' : 'Expand sidebar'}</span>
    </Button>
  )
}

function SidebarRail(params: React.ComponentProps<'button'>) {
  const { className, ...props } = params
  const { isMobile, open, openMobile, sidebarId, toggleSidebar } = useSidebar()
  const expanded = isMobile ? openMobile : open

  return (
    <button
      type="button"
      data-sidebar="rail"
      data-slot="sidebar-rail"
      data-state={expanded ? 'expanded' : 'collapsed'}
      aria-controls={sidebarId}
      aria-expanded={expanded}
      aria-label={expanded ? 'Collapse sidebar' : 'Expand sidebar'}
      tabIndex={-1}
      onClick={toggleSidebar}
      title={expanded ? 'Collapse sidebar' : 'Expand sidebar'}
      className={mergeClassNames(
        'hover:after:bg-sidebar-border absolute inset-y-0 z-20 hidden w-4 transition-all duration-(--motion-fast) ease-(--ease-standard) motion-reduce:transition-none group-data-[side=left]:-right-4 group-data-[side=right]:left-0 after:absolute after:inset-y-0 after:start-1/2 after:w-[2px] sm:flex ltr:-translate-x-1/2 rtl:-translate-x-1/2',
        'in-data-[side=left]:cursor-w-resize in-data-[side=right]:cursor-e-resize',
        '[[data-side=left][data-state=collapsed]_&]:cursor-e-resize [[data-side=right][data-state=collapsed]_&]:cursor-w-resize',
        'hover:group-data-[collapsible=offcanvas]:bg-sidebar group-data-[collapsible=offcanvas]:translate-x-0 group-data-[collapsible=offcanvas]:after:left-full',
        '[[data-side=left][data-collapsible=offcanvas]_&]:-right-2',
        '[[data-side=right][data-collapsible=offcanvas]_&]:-left-2',
        className,
      )}
      {...props}
    />
  )
}

function SidebarInset(params: React.ComponentProps<'main'>) {
  const { className, ...props } = params
  return (
    <main
      data-slot="sidebar-inset"
      className={mergeClassNames('bg-background relative flex min-h-svh w-full flex-1 flex-col', className)}
      {...props}
    />
  )
}

function SidebarInput(params: React.ComponentProps<typeof Input>) {
  const { className, ...props } = params
  return (
    <Input data-slot="sidebar-input" data-sidebar="input" className={mergeClassNames('bg-background h-8 w-full shadow-none', className)} {...props} />
  )
}

function SidebarHeader(params: React.ComponentProps<'div'>) {
  const { className, ...props } = params
  return (
    <div
      data-slot="sidebar-header"
      data-sidebar="header"
      className={mergeClassNames(
        'gap-2 px-3 py-3 flex flex-col transition-opacity duration-(--motion-fast) ease-(--ease-standard) group-data-[collapsible=offcanvas]:opacity-0 motion-reduce:transition-none',
        className,
      )}
      {...props}
    />
  )
}

function SidebarFooter(params: React.ComponentProps<'div'>) {
  const { className, ...props } = params
  return (
    <div
      data-slot="sidebar-footer"
      data-sidebar="footer"
      className={mergeClassNames(
        'gap-2 p-3 flex flex-col transition-opacity duration-(--motion-fast) ease-(--ease-standard) group-data-[collapsible=offcanvas]:opacity-0 motion-reduce:transition-none',
        className,
      )}
      {...props}
    />
  )
}

function SidebarSeparator(params: React.ComponentProps<typeof Separator>) {
  const { className, ...props } = params
  return (
    <Separator data-slot="sidebar-separator" data-sidebar="separator" className={mergeClassNames('bg-sidebar-border mx-2 w-auto', className)} {...props} />
  )
}

function SidebarContent(params: React.ComponentProps<'div'>) {
  const { className, ...props } = params
  return (
    <div
      data-slot="sidebar-content"
      data-sidebar="content"
      className={mergeClassNames(
        'no-scrollbar gap-1 flex min-h-0 flex-1 flex-col overflow-auto px-2 transition-opacity duration-(--motion-fast) ease-(--ease-standard) group-data-[collapsible=icon]:overflow-hidden group-data-[collapsible=offcanvas]:opacity-0 motion-reduce:transition-none',
        className,
      )}
      {...props}
    />
  )
}

function SidebarGroup(params: React.ComponentProps<'div'>) {
  const { className, ...props } = params
  return (
    <div data-slot="sidebar-group" data-sidebar="group" className={mergeClassNames('px-1 relative flex w-full min-w-0 flex-col', className)} {...props} />
  )
}

function SidebarGroupLabel(params: React.ComponentProps<'div'> & SidebarGroupLabelParams) {
  const { className, asChild = false, ...props } = params
  const Comp = asChild ? Slot.Root : 'div'

  return (
    <Comp
      data-slot="sidebar-group-label"
      data-sidebar="group-label"
      className={mergeClassNames(
        // Cloudflare section label: 13px/15.29, 500, #737373,
        // margin-top 16px / margin-bottom 8px, 12px horizontal padding.
        'text-muted-foreground ring-sidebar-ring mt-4 mb-1.5 flex h-auto shrink-0 items-center rounded-(--radius-ui-sm) px-3 text-ui-sm leading-[15.29px] font-medium tracking-[-0.01em] transition-[margin,opacity] duration-(--motion-base) ease-(--ease-standard) motion-reduce:transition-none group-data-[collapsible=icon]:-mt-8 group-data-[collapsible=icon]:opacity-0 focus-visible:ring-2 [&>svg]:size-4 outline-hidden [&>svg]:shrink-0',
        className,
      )}
      {...props}
    />
  )
}

function SidebarGroupAction(params: React.ComponentProps<'button'> & SidebarGroupActionParams) {
  const { className, asChild = false, ...props } = params
  const Comp = asChild ? Slot.Root : 'button'

  return (
    <Comp
      data-slot="sidebar-group-action"
      data-sidebar="group-action"
      className={mergeClassNames(
        'text-sidebar-foreground ring-sidebar-ring hover:bg-sidebar-accent hover:text-sidebar-accent-foreground absolute top-3.5 right-3 w-5 rounded-md p-0 focus-visible:ring-2 [&>svg]:size-4 flex aspect-square items-center justify-center outline-hidden transition-transform group-data-[collapsible=icon]:hidden after:absolute after:-inset-2 md:after:hidden [&>svg]:shrink-0',
        className,
      )}
      {...props}
    />
  )
}

function SidebarGroupContent(params: React.ComponentProps<'div'>) {
  const { className, ...props } = params
  return (
    <div data-slot="sidebar-group-content" data-sidebar="group-content" className={mergeClassNames('text-sm w-full', className)} {...props} />
  )
}

function SidebarMenu(params: React.ComponentProps<'ul'>) {
  const { className, ...props } = params
  return (
    <ul data-slot="sidebar-menu" data-sidebar="menu" className={mergeClassNames('gap-px flex w-full min-w-0 flex-col', className)} {...props} />
  )
}

function SidebarMenuItem(params: React.ComponentProps<'li'>) {
  const { className, ...props } = params
  return (
    <li data-slot="sidebar-menu-item" data-sidebar="menu-item" className={mergeClassNames('group/menu-item relative', className)} {...props} />
  )
}

const sidebarMenuButtonVariants = cva(
  'ring-sidebar-ring hover:bg-sidebar-accent hover:text-sidebar-accent-foreground active:bg-sidebar-accent active:text-sidebar-accent-foreground data-active:bg-sidebar-accent data-active:text-sidebar-accent-foreground data-open:hover:bg-sidebar-accent data-open:hover:text-sidebar-accent-foreground gap-2 rounded-(--radius-ui-md) px-3 py-0 text-left text-ui-sm leading-[15.29px] font-medium tracking-[-0.01em] transition-[width,height,padding,background-color,color] duration-(--motion-fast) group-has-data-[sidebar=menu-action]/menu-item:pr-8 group-data-[collapsible=icon]:size-8! group-data-[collapsible=icon]:p-2! focus-visible:ring-2 peer/menu-button flex w-full items-center overflow-hidden outline-hidden group/menu-button disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50 [&>span:last-child]:truncate [&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        default: 'hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
        outline: 'bg-background hover:bg-sidebar-accent hover:text-sidebar-accent-foreground shadow-[0_0_0_1px_hsl(var(--sidebar-border))] hover:shadow-[0_0_0_1px_hsl(var(--sidebar-accent))]',
      },
      size: {
        default: 'h-(--row-nav) text-ui-sm',
        sm: 'h-7 text-xs',
        lg: 'h-12 text-sm group-data-[collapsible=icon]:p-0!',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
)

function SidebarMenuButton(
  params: React.ComponentProps<'button'> & SidebarMenuButtonParams & VariantProps<typeof sidebarMenuButtonVariants>,
) {
  const { asChild = false, isActive = false, variant = 'default', size = 'default', tooltip: tooltipProp, className, ...props } = params
  const Comp = asChild ? Slot.Root : 'button'
  const { isMobile, state } = useSidebar()

  const button = (
    <Comp
      data-slot="sidebar-menu-button"
      data-sidebar="menu-button"
      data-size={size}
      data-active={isActive}
      className={mergeClassNames(sidebarMenuButtonVariants({ variant, size }), className)}
      {...props}
    />
  )

  if (!tooltipProp) {
    return button
  }

  const tooltip = typeof tooltipProp === 'string' ? { children: tooltipProp } : tooltipProp

  return (
    <Tooltip>
      <TooltipTrigger asChild>{button}</TooltipTrigger>
      <TooltipContent side="right" align="center" hidden={state !== 'collapsed' || isMobile} {...tooltip} />
    </Tooltip>
  )
}

function SidebarMenuAction(params: React.ComponentProps<'button'> & SidebarMenuActionParams) {
  const { className, asChild = false, showOnHover = false, ...props } = params
  const Comp = asChild ? Slot.Root : 'button'

  return (
    <Comp
      data-slot="sidebar-menu-action"
      data-sidebar="menu-action"
      className={mergeClassNames(
        'text-sidebar-foreground ring-sidebar-ring hover:bg-sidebar-accent hover:text-sidebar-accent-foreground peer-hover/menu-button:text-sidebar-accent-foreground absolute top-1.5 right-1 aspect-square w-5 rounded-md p-0 peer-data-[size=default]/menu-button:top-1.5 peer-data-[size=lg]/menu-button:top-2.5 peer-data-[size=sm]/menu-button:top-1 focus-visible:ring-2 [&>svg]:size-4 flex items-center justify-center outline-hidden transition-transform group-data-[collapsible=icon]:hidden after:absolute after:-inset-2 md:after:hidden [&>svg]:shrink-0',
        showOnHover &&
          'peer-data-active/menu-button:text-sidebar-accent-foreground group-focus-within/menu-item:opacity-100 group-hover/menu-item:opacity-100 data-open:opacity-100 md:opacity-0',
        className,
      )}
      {...props}
    />
  )
}

function SidebarMenuBadge(params: React.ComponentProps<'div'>) {
  const { className, ...props } = params
  return (
    <div
      data-slot="sidebar-menu-badge"
      data-sidebar="menu-badge"
      className={mergeClassNames(
        'text-sidebar-foreground peer-hover/menu-button:text-sidebar-accent-foreground peer-data-active/menu-button:text-sidebar-accent-foreground pointer-events-none absolute right-1 flex h-5 min-w-5 rounded-md px-1 text-xs font-medium peer-data-[size=default]/menu-button:top-1.5 peer-data-[size=lg]/menu-button:top-2.5 peer-data-[size=sm]/menu-button:top-1 flex items-center justify-center tabular-nums select-none group-data-[collapsible=icon]:hidden',
        className,
      )}
      {...props}
    />
  )
}

function SidebarMenuSkeleton(params: React.ComponentProps<'div'> & SidebarMenuSkeletonParams) {
  const { className, showIcon = false, ...props } = params
  // Random width between 50 to 90%.
  const [width] = useState(() => {
    return `${Math.floor(Math.random() * 40) + 50}%`
  })

  return (
    <div data-slot="sidebar-menu-skeleton" data-sidebar="menu-skeleton" className={mergeClassNames('h-8 gap-2 rounded-md px-2 flex items-center', className)} {...props}>
      {showIcon && <Skeleton className="size-4 rounded-md" data-sidebar="menu-skeleton-icon" />}
      <Skeleton
        className="h-4 max-w-(--skeleton-width) flex-1"
        data-sidebar="menu-skeleton-text"
        style={
          {
            '--skeleton-width': width,
          } as React.CSSProperties
        }
      />
    </div>
  )
}

function SidebarMenuSub(params: React.ComponentProps<'ul'>) {
  const { className, ...props } = params
  return (
    <ul
      data-slot="sidebar-menu-sub"
      data-sidebar="menu-sub"
      className={mergeClassNames('border-sidebar-border mx-3.5 translate-x-px gap-1 border-l px-2.5 py-0.5 group-data-[collapsible=icon]:hidden flex min-w-0 flex-col', className)}
      {...props}
    />
  )
}

function SidebarMenuSubItem(params: React.ComponentProps<'li'>) {
  const { className, ...props } = params
  return (
    <li data-slot="sidebar-menu-sub-item" data-sidebar="menu-sub-item" className={mergeClassNames('group/menu-sub-item relative', className)} {...props} />
  )
}

function SidebarMenuSubButton(params: React.ComponentProps<'a'> & SidebarMenuSubButtonParams) {
  const { asChild = false, size = 'md', isActive = false, className, ...props } = params
  const Comp = asChild ? Slot.Root : 'a'

  return (
    <Comp
      data-slot="sidebar-menu-sub-button"
      data-sidebar="menu-sub-button"
      data-size={size}
      data-active={isActive}
      className={mergeClassNames(
        'text-sidebar-foreground ring-sidebar-ring hover:bg-sidebar-accent hover:text-sidebar-accent-foreground active:bg-sidebar-accent active:text-sidebar-accent-foreground [&>svg]:text-sidebar-accent-foreground data-active:bg-sidebar-accent data-active:text-sidebar-accent-foreground h-7 gap-2 rounded-md px-2 focus-visible:ring-2 data-[size=md]:text-sm data-[size=sm]:text-xs [&>svg]:size-4 flex min-w-0 -translate-x-px items-center overflow-hidden outline-hidden group-data-[collapsible=icon]:hidden disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50 [&>span:last-child]:truncate [&>svg]:shrink-0',
        className,
      )}
      {...props}
    />
  )
}

export {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInput,
  SidebarInset,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSkeleton,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarProvider,
  SidebarRail,
  SidebarSeparator,
  SidebarTrigger,
  useSidebar,
}
