import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { cn } from '@/lib/cn'
import { Tooltip } from './Tooltip'

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  'aria-label': string
  children: ReactNode
  tooltip?: boolean
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { className, children, type = 'button', tooltip = true, ...rest },
  ref,
) {
  const btn = (
    <button
      ref={ref}
      type={type}
      className={cn(
        'inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-muted transition-colors duration-150 ease-out hover:bg-hover hover:text-text disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  )
  return tooltip ? <Tooltip label={rest['aria-label']}>{btn}</Tooltip> : btn
})
