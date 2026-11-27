import { RefreshCwIcon, XIcon, SearchIcon } from 'lucide-react'

import { Button } from '../../ui/button.js'

export type RefreshButtonProps = {
  onClick: () => void
  loading?: boolean
  label?: string
}

export function RefreshButton(props: RefreshButtonProps) {
  const { onClick, loading = false, label = 'Refresh' } = props

  return (
    <Button variant="outline" size="icon" className="size-9" onClick={onClick} disabled={loading} aria-label={label} title={label}>
      <RefreshCwIcon className={loading ? 'size-4 animate-spin' : 'size-4'} />
    </Button>
  )
}

export type ResetButtonProps = {
  onClick: () => void
  label?: string
}

export function ResetButton(props: ResetButtonProps) {
  const { onClick, label = 'Reset' } = props

  return (
    <Button onClick={onClick} variant="outline" size="icon" className="size-9" aria-label={label} title={label}>
      <XIcon className="size-4" />
    </Button>
  )
}

export type FilterActionsProps = {
  onApply: () => void
  onReset: () => void
  onRefresh?: () => void
  loading?: boolean
  applyLabel?: string
  resetLabel?: string
  refreshLabel?: string
}

export function FilterActions(props: FilterActionsProps) {
  const { onApply, onReset, onRefresh, loading = false, applyLabel = '应用筛选', resetLabel = '重置', refreshLabel = '刷新' } = props

  return (
    <div className="flex shrink-0 items-center gap-2">
      <Button onClick={onApply} className="h-9">
        <SearchIcon className="size-4" />
        {applyLabel}
      </Button>
      <ResetButton onClick={onReset} label={resetLabel} />
      {onRefresh && <RefreshButton onClick={onRefresh} loading={loading} label={refreshLabel} />}
    </div>
  )
}
