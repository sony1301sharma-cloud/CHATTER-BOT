import { useEffect, type RefObject } from 'react'

/** Calls onDismiss on Escape or on a pointer-down outside all given refs. */
export function useDismiss(
  open: boolean,
  onDismiss: () => void,
  refs: RefObject<HTMLElement | null>[],
): void {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onDismiss()
      }
    }
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node
      if (refs.every((r) => !r.current?.contains(t))) onDismiss()
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('mousedown', onDown)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('mousedown', onDown)
    }
  }, [open, onDismiss, refs])
}
