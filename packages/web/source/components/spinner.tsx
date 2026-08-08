import { mergeClassNames } from "../utils/merge-class-names/index.js"
import { Loader2Icon } from "lucide-react"

function Spinner(params: React.ComponentProps<"svg">) {
  const { className, ...props } = params
  return (
    <Loader2Icon role="status" aria-label="Loading" className={mergeClassNames("size-4 animate-spin", className)} {...props} />
  )
}

export { Spinner }
