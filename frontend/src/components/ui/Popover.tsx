import { useCallback, useId, useMemo, useRef, type ReactNode, type RefObject } from 'react'
import { cn } from '@/lib/cn'
import { useDismiss } from './useDismiss'

export interface PopoverTriggerProps {
  ref: RefObject<HTMLButtonElement>
  'aria-haspopup': 'dialog'
  'aria-expanded': boolean
  'aria-controls': string
  onClick: () => void
}

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Render the trigger; spread the given props onto the button. */
  trigger: (triggerProps: PopoverTriggerProps) => ReactNode
  children: ReactNode
  align?: 'start' | 'end'
  side?: 'top' | 'bottom'
  className?: string
  label: string
}

export function Popover({
  open,
  onOpenChange,
  trigger,
  children,
  align = 'start',
  side = 'bottom',
  className,
  label,
}: Props) {
  const id = useId()
  const triggerRef = useRef<HTMLButtonElement>(null)
  const wrapRef = useRef<HTMLSpanElement>(null)
  const refs = useMemo(() => [wrapRef], [])
  const close = useCallback(() => {
    onOpenChange(false)
    triggerRef.current?.focus()
  }, [onOpenChange])
  useDismiss(open, close, refs)
  return (
    <span ref={wrapRef} className="relative inline-flex">
      {trigger({
        ref: triggerRef,
        'aria-haspopup': 'dialog',
        'aria-expanded': open,
        'aria-controls': id,
        onClick: () => onOpenChange(!open),
      })}
      {open && (
        <div
          id={id}
          role="dialog"
          aria-label={label}
          className={cn(
            'absolute z-40 min-w-[12rem] rounded-xl border border-border bg-surface p-3 shadow-soft animate-pop-in',
            side === 'bottom' ? 'top-full mt-1.5' : 'bottom-full mb-1.5',
            align === 'start' ? 'left-0' : 'right-0',
            className,
          )}
        >
          {children}
        </div>
      )}
    </span>
  )
}
