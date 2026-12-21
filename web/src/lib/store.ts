import { useCallback, useEffect, useState } from 'react'

export interface StoredSet {
  items: Set<string>
  toggle: (id: string) => void
  clear: () => void
}

/** A set of ids kept in this browser's localStorage (saved jobs, hidden jobs). */
export function useStoredSet(key: string): StoredSet {
  const [items, setItems] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(key) ?? '[]'))
    } catch {
      return new Set()
    }
  })
  useEffect(() => {
    localStorage.setItem(key, JSON.stringify([...items]))
  }, [key, items])
  const toggle = useCallback((id: string) => {
    setItems((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])
  const clear = useCallback(() => setItems(new Set()), [])
  return { items, toggle, clear }
}
