import { createContext } from 'react'

import type { BootScope } from '@taicode/common-base/boot'

export interface BootContextValue {
  readonly scope: BootScope
}

export const BootContext = createContext<BootContextValue | null>(null)
