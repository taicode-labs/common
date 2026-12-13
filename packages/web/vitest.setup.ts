// Import jest-dom matchers and extend vitest's expect manually
import * as matchers from '@testing-library/jest-dom/matchers'
import { cleanup } from '@testing-library/react'
import { expect, afterEach } from 'vitest'

expect.extend(matchers)

afterEach(cleanup)

// Node 26 的全局自带 web storage 访问器（没带 --localstorage-file 时读出来是 undefined），
// vitest 见全局已有同名属性就不再拷 jsdom 的实现；这里把 jsdom 真正的 Storage 补回去。
const jsdomWindow = (globalThis as { jsdom?: { window: Window } }).jsdom?.window
if (jsdomWindow !== undefined) {
  for (const key of ['localStorage', 'sessionStorage'] as const) {
    const storage = jsdomWindow[key]
    if (storage !== undefined) {
      Object.defineProperty(globalThis, key, { configurable: true, writable: true, value: storage })
    }
  }
}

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

if (typeof globalThis.ResizeObserver === 'undefined') {
  class ResizeObserverMock {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Object.defineProperty(globalThis, 'ResizeObserver', {
    configurable: true,
    writable: true,
    value: ResizeObserverMock,
  })
}

if (typeof Element !== 'undefined' && typeof Element.prototype.scrollIntoView !== 'function') {
  Object.defineProperty(Element.prototype, 'scrollIntoView', {
    configurable: true,
    writable: true,
    value: () => {},
  })
}
