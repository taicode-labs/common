import { ArrowLeftIcon } from 'lucide-react'
import { Button } from '../../components/ui/button.js'

type PageBackButtonProps = {
  label?: string
  context?: string
  onClick: () => void
}

export function PageBackButton(props: PageBackButtonProps) {
  const { label = 'Back', context, onClick } = props

  return (
    <div className="flex min-h-9 min-w-0 items-center gap-2">
      <Button variant="ghost" size="sm" onClick={onClick} className="-ml-2 shrink-0 gap-1.5 px-2">
        <ArrowLeftIcon className="size-4" />
        <span>{label}</span>
      </Button>
      {context && <span className="truncate text-sm text-muted-foreground">{context}</span>}
    </div>
  )
}
