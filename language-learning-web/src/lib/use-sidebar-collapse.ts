import { useEffect, useState } from 'react'

export function useSidebarCollapse(storageKey: string) {
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return window.localStorage.getItem(storageKey) === 'true'
    } catch {
      return false
    }
  })

  useEffect(() => {
    try {
      window.localStorage.setItem(storageKey, String(collapsed))
    } catch {
      // The controls still work when browser storage is unavailable.
    }
  }, [storageKey, collapsed])

  return [collapsed, setCollapsed] as const
}
