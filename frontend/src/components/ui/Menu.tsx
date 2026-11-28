import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from 'react'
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
  className?: string
  onOpenChange?: (open: boolean) => void
}

/** Accessible dropdown menu: arrow keys, Home/End, Esc closes and returns focus. */
export function Menu({
  items,
  label,
  trigger,
  align = 'end',
  side = 'bottom',
  className,
  onOpenChange,
}: Props) {
  const [open, setOpenState] = useState(false)
  const id = useId()
  const triggerRef = useRef<HTMLButtonElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const wrapRef = useRef<HTMLSpanElement>(null)
  const refs = useMemo(() => [wrapRef], [])

  const setOpen = useCallback(
    (v: boolean) => {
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
      {open && (
        <div
          ref={listRef}
          id={id}
          role="menu"
          aria-label={label}
          onKeyDown={onListKey}
          className={cn(
            'absolute z-40 min-w-[10rem] rounded-xl border border-border bg-surface p-1 shadow-soft animate-pop-in',
            side === 'bottom' ? 'top-full mt-1' : 'bottom-full mb-1',
            align === 'end' ? 'right-0' : 'left-0',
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
                'flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm transition-colors duration-150 hover:bg-hover focus-visible:bg-hover',
                it.danger ? 'text-danger' : 'text-text',
              )}
            >
              {it.icon}
              {it.label}
            </button>
          ))}
        </div>
      )}
    </span>
  )
}
