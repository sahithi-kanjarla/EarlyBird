import { useCallback, useEffect, useState } from 'react'

export interface StoredSet {
  items: Set<string>
  toggle: (id: string) => void
  clear: () => void
}

/** A set of ids kept in this browser's localStorage (saved jobs, hidden jobs).
 *  `oldKey` is read once when `key` is empty, so data saved under an earlier name is kept. */
export function useStoredSet(key: string, oldKey?: string): StoredSet {
  const [items, setItems] = useState<Set<string>>(() => {
    try {
      const raw = localStorage.getItem(key) ?? (oldKey ? localStorage.getItem(oldKey) : null)
      return new Set(JSON.parse(raw ?? '[]'))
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
