import { useCallback, useState } from 'react'

export function useLoading(initialState = false) {
  const [loading, setLoading] = useState(initialState)

  const withLoading = useCallback(async <T,>(operation: () => Promise<T>): Promise<T> => {
    setLoading(true)
    try {
      return await operation()
    } finally {
      setLoading(false)
    }
  }, [])

  return { loading, setLoading, withLoading }
}
