import { useSyncExternalStore } from 'react'

function subscribe(callback: () => void): () => void {
  window.addEventListener('online', callback)
  window.addEventListener('offline', callback)

  return () => {
    window.removeEventListener('online', callback)
    window.removeEventListener('offline', callback)
  }
}

function getSnapshot(): boolean {
  return !navigator.onLine
}

/** 服务端渲染时先按在线处理，避免读 `navigator` */
function getServerSnapshot(): boolean {
  return false
}

/**
 * Hook to detect offline status
 * @returns {boolean} Whether the app is offline
 */
export function useOffline(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
}
