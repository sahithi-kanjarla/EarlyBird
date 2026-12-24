import { useEffect, type RefObject } from 'react'

const CAN_FOCUS = 'a[href], button:not([disabled]), input:not([disabled]), select, textarea, summary, [tabindex="0"]'

/** For a panel over the page: Tab stays inside it, and when it closes the focus goes back to
 *  what opened it. A dialog opened on top of it (Tailor, for example) handles its own keys. */
export function useDialog(box: RefObject<HTMLElement | null>, open: boolean) {
  useEffect(() => {
    if (!open) return
    const before = document.activeElement as HTMLElement | null
    const onKey = (e: KeyboardEvent) => {
      const el = box.current
      if (e.key !== 'Tab' || !el || !el.contains(document.activeElement)) return
      const all = [...el.querySelectorAll<HTMLElement>(CAN_FOCUS)].filter((x) => x.offsetParent !== null)
      const [first, last] = [all[0], all[all.length - 1]]
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault()
        last?.focus()
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first?.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      if (before?.isConnected) before.focus()
    }
  }, [box, open])
}
