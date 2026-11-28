import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { FileText, Globe } from 'lucide-react'
import { formatDate } from '@/lib/dates'
import type { Citation } from '@/types/api'

export function CitationCard({ citation }: { citation: Citation }) {
  if (citation.type === 'document') {
    return (
      <div className="space-y-1.5">
        <div className="flex items-center gap-1.5 text-sm font-medium text-text">
          <FileText className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
          <span className="truncate">{citation.filename ?? 'Document'}</span>
        </div>
        {citation.page !== null && <p className="text-xs text-muted">Page {citation.page}</p>}
        <p className="line-clamp-3 text-xs leading-relaxed text-text">{citation.snippet}</p>
      </div>
    )
  }
  const date = formatDate(citation.published_at)
  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-1.5 text-xs text-muted">
        <Globe className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
        <span className="truncate">{citation.source ?? 'Web'}</span>
        {date && <span aria-hidden="true">·</span>}
        {date && <span className="shrink-0">{date}</span>}
      </div>
      <p className="line-clamp-3 text-sm font-medium text-text">{citation.title ?? citation.url}</p>
    </div>
  )
}

interface Props {
  citation: Citation
  onOpenSource: (citation: Citation) => void
}

const POPOVER_W = 288

/** Superscript `[n]` chip with a hover/focus popover. Documents open the Source panel; web opens a tab. */
export function CitationChip({ citation, onOpenSource }: Props) {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<{ left: number; top: number; below: boolean }>({
    left: 0,
    top: 0,
    below: false,
  })
  const ref = useRef<HTMLElement | null>(null)
  const id = useId()

  const show = useCallback(() => {
    const el = ref.current
    if (el) {
      const r = el.getBoundingClientRect()
      const left = Math.min(
        Math.max(8, r.left + r.width / 2 - POPOVER_W / 2),
        Math.max(8, window.innerWidth - POPOVER_W - 8),
      )
      const below = r.top < 160
      setPos({ left, top: below ? r.bottom + 6 : r.top - 6, below })
    }
    setOpen(true)
  }, [])
  const hide = useCallback(() => setOpen(false), [])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])

  const cls =
    'ml-0.5 inline-flex h-[18px] min-w-[18px] -translate-y-[0.4em] items-center justify-center rounded-md bg-active px-1 align-baseline text-[11px] font-medium leading-none text-primary transition-colors duration-150 ease-out hover:bg-primary hover:text-on-primary'
  const common = {
    onMouseEnter: show,
    onMouseLeave: hide,
    onFocus: show,
    onBlur: hide,
    'aria-describedby': open ? id : undefined,
  }
  const label =
    citation.type === 'document'
      ? `Citation ${citation.n}: ${citation.filename ?? 'document'}${citation.page !== null ? `, page ${citation.page}` : ''}`
      : `Citation ${citation.n}: ${citation.title ?? citation.source ?? 'web source'}`

  let trigger: ReactNode
  if (citation.type === 'web' && citation.url) {
    trigger = (
      <a
        ref={(el) => {
          ref.current = el
        }}
        href={citation.url}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`${label} (opens in a new tab)`}
        className={cls}
        {...common}
      >
        {citation.n}
      </a>
    )
  } else {
    trigger = (
      <button
        ref={(el) => {
          ref.current = el
        }}
        type="button"
        aria-label={label}
        onClick={() => {
          hide()
          onOpenSource(citation)
        }}
        className={cls}
        {...common}
      >
        {citation.n}
      </button>
    )
  }

  return (
    <>
      {trigger}
      {open &&
        createPortal(
          <div
            id={id}
            role="tooltip"
            style={{
              left: pos.left,
              top: pos.top,
              width: POPOVER_W,
              transform: pos.below ? undefined : 'translateY(-100%)',
            }}
            className="pointer-events-none fixed z-50 rounded-xl border border-border bg-surface p-3 text-left shadow-soft animate-fade-in"
          >
            <CitationCard citation={citation} />
          </div>,
          document.body,
        )}
    </>
  )
}
