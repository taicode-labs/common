import { cn } from "../../utils/cn/index.js"
import { Loader2Icon } from "lucide-react"

function Spinner(params: React.ComponentProps<"svg">) {
  const { className, ...props } = params
  return (
    <Loader2Icon role="status" aria-label="Loading" className={cn("size-4 animate-spin", className)} {...props} />
  )
}

export { Spinner }
