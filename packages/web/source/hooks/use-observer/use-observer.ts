import { reaction } from 'mobx'
import { useState, useEffect } from 'react'

export function useObserver<T>(initialValue: T): T
export function useObserver<T, U>(initialValue: T, selector: (v: T) => U): U
export function useObserver<T, U>(initialValue: T, selector?: (v: T) => U): U | T {
  const [, refresh] = useState({})

  useEffect(() => {
    if (initialValue == null) return
    if (selector == null) return
    return reaction(
      () => selector(initialValue),
      () => refresh({})
    )
  }, [selector, initialValue])


  if (selector == null) {
    return initialValue as T
  }

  return selector(initialValue)
}
