// Import jest-dom matchers and extend vitest's expect manually
import * as matchers from '@testing-library/jest-dom/matchers'
import { cleanup } from '@testing-library/react'
import { expect, afterEach } from 'vitest'

expect.extend(matchers)

afterEach(cleanup)

// jsdom 的 scrollTo 只会抛 "Not implemented"；TanStack 的 scroll restoration 在每次导航后会调用它
if (typeof window !== 'undefined') {
  Object.defineProperty(window, 'scrollTo', { writable: true, value: () => {} })
}

// jsdom 没有实现 matchMedia；内核默认挂载的 Toaster（sonner）会读它决定主题
if (typeof window !== 'undefined' && typeof window.matchMedia !== 'function') {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  })
}
