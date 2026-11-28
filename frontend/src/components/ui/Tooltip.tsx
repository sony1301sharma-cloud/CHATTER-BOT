import { cloneElement, useId, useState, type ReactElement } from 'react'

interface Props {
  label: string
  children: ReactElement<{ 'aria-describedby'?: string }>
  side?: 'top' | 'bottom' | 'right'
}

const pos = {
  top: 'bottom-full left-1/2 mb-1.5 -translate-x-1/2',
  bottom: 'top-full left-1/2 mt-1.5 -translate-x-1/2',
  right: 'left-full top-1/2 ml-1.5 -translate-y-1/2',
}

/** Lightweight tooltip: shows on hover and keyboard focus, Esc hides it. */
export function Tooltip({ label, children, side = 'top' }: Props) {
  const id = useId()
  const [open, setOpen] = useState(false)
  return (
    <span
      className="relative inline-flex"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
      onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}
    >
      {cloneElement(children, { 'aria-describedby': open ? id : undefined })}
      {open && (
        <span
          id={id}
          role="tooltip"
          className={`pointer-events-none absolute z-50 whitespace-nowrap rounded-lg bg-text px-2 py-1 text-xs text-on-primary animate-fade-in ${pos[side]}`}
        >
          {label}
        </span>
      )}
    </span>
  )
}
