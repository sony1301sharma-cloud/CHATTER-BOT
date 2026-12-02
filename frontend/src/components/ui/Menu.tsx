import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from 'react'
import { createPortal } from 'react-dom'
import { cn } from '@/lib/cn'
import { useDismiss } from './useDismiss'

export interface MenuItem {
  label: string
  icon?: ReactNode
  onSelect: () => void
  danger?: boolean
}

export interface MenuTriggerProps {
  ref: RefObject<HTMLButtonElement>
  'aria-haspopup': 'menu'
  'aria-expanded': boolean
  'aria-controls': string
  onClick: (e: MouseEvent) => void
  onKeyDown: (e: KeyboardEvent) => void
}

interface Props {
  items: MenuItem[]
  label: string
  trigger: (p: MenuTriggerProps) => ReactNode
  align?: 'start' | 'end'
  side?: 'top' | 'bottom'
  /** Render via portal with fixed viewport-aware coordinates to escape overflow clipping. */
  portal?: boolean
  className?: string
  onOpenChange?: (open: boolean) => void
}

function computeMenuPosition(
  rect: DOMRect,
  menuWidth: number,
  menuHeight: number,
): { top: number; left: number } {
  const vw = window.innerWidth
  const vh = window.innerHeight
  const margin = 8
  const gap = 6

  // Prefer placing beside the trigger on the right when space allows so adjacent items stay visible.
  if (rect.right + gap + menuWidth <= vw - margin) {
    const top = Math.max(margin, Math.min(rect.top, vh - menuHeight - margin))
    return { top, left: rect.right + gap }
  }

  const left = Math.max(margin, Math.min(rect.right - menuWidth, vw - menuWidth - margin))
  const fitsBelow = rect.bottom + gap + menuHeight <= vh - margin
  const fitsAbove = rect.top - gap - menuHeight >= margin
  const top = fitsBelow
    ? rect.bottom + gap
    : fitsAbove
      ? rect.top - gap - menuHeight
      : Math.max(margin, vh - menuHeight - margin)
  return { top, left }
}

/** Accessible dropdown menu: arrow keys, Home/End, Esc closes and returns focus. */
export function Menu({
  items,
  label,
  trigger,
  align = 'end',
  side = 'bottom',
  portal = false,
  className,
  onOpenChange,
}: Props) {
  const [open, setOpenState] = useState(false)
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null)
  const id = useId()
  const triggerRef = useRef<HTMLButtonElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const wrapRef = useRef<HTMLSpanElement>(null)
  const refs = useMemo(() => [wrapRef, listRef], [])

  const setOpen = useCallback(
    (v: boolean) => {
      if (!v) setPos(null)
      setOpenState(v)
      onOpenChange?.(v)
    },
    [onOpenChange],
  )
  const close = useCallback(() => {
    setOpen(false)
    triggerRef.current?.focus()
  }, [setOpen])
  useDismiss(open, close, refs)

  useLayoutEffect(() => {
    if (!open || !portal) return
    const update = () => {
      const triggerEl = triggerRef.current
      const menuEl = listRef.current
      if (!triggerEl || !menuEl) return
      const rect = triggerEl.getBoundingClientRect()
      setPos(computeMenuPosition(rect, menuEl.offsetWidth || 160, menuEl.offsetHeight || 88))
    }
    update()
    window.addEventListener('scroll', update, true)
    window.addEventListener('resize', update)
    return () => {
      window.removeEventListener('scroll', update, true)
      window.removeEventListener('resize', update)
    }
  }, [open, portal])

  useEffect(() => {
    if (open) listRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus()
  }, [open])

  const onListKey = (e: KeyboardEvent) => {
    const els = Array.from(
      listRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [],
    )
    const i = els.indexOf(document.activeElement as HTMLElement)
    const go = (n: number) => {
      e.preventDefault()
      els[(n + els.length) % els.length]?.focus()
    }
    if (e.key === 'ArrowDown') go(i + 1)
    else if (e.key === 'ArrowUp') go(i - 1)
    else if (e.key === 'Home') go(0)
    else if (e.key === 'End') go(els.length - 1)
    else if (e.key === 'Tab') setOpen(false)
  }

  const menuEl = open ? (
    <div
      ref={listRef}
      id={id}
      role="menu"
      aria-label={label}
      onKeyDown={onListKey}
      style={
        portal
          ? {
              top: pos?.top ?? 0,
              left: pos?.left ?? 0,
              visibility: pos ? 'visible' : 'hidden',
            }
          : undefined
      }
      className={cn(
        'min-w-[10rem] max-w-[calc(100vw-16px)] space-y-0.5 rounded-xl border border-border bg-surface p-1.5 shadow-[0_4px_16px_rgba(60,40,120,0.1)] animate-pop-in',
        portal
          ? 'fixed z-50'
          : cn(
              'absolute z-40',
              side === 'bottom' ? 'top-full mt-1' : 'bottom-full mb-1',
              align === 'end' ? 'right-0' : 'left-0',
            ),
        className,
      )}
    >
      {items.map((it) => (
        <button
          key={it.label}
          role="menuitem"
          type="button"
          tabIndex={-1}
          onClick={(e) => {
            e.stopPropagation()
            setOpen(false)
            it.onSelect()
          }}
          className={cn(
            'flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm transition-colors duration-150 hover:bg-hover focus-visible:bg-hover focus-visible:ring-inset focus-visible:ring-offset-0',
            it.danger ? 'text-danger' : 'text-text',
          )}
        >
          {it.icon}
          <span>{it.label}</span>
        </button>
      ))}
    </div>
  ) : null

  return (
    <span ref={wrapRef} className="relative inline-flex">
      {trigger({
        ref: triggerRef,
        'aria-haspopup': 'menu',
        'aria-expanded': open,
        'aria-controls': id,
        onClick: (e) => {
          e.stopPropagation()
          setOpen(!open)
        },
        onKeyDown: (e) => {
          if (e.key === 'ArrowDown' && !open) {
            e.preventDefault()
            setOpen(true)
          }
        },
      })}
      {portal && menuEl ? createPortal(menuEl, document.body) : menuEl}
    </span>
  )
}
