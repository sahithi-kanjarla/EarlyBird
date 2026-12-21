import { useCallback, useEffect, useState } from 'react'

/** A set of ids kept in this browser's localStorage (saved jobs, hidden jobs). */
export function useStoredSet(key: string): [Set<string>, (id: string) => void] {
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
  return [items, toggle]
}
