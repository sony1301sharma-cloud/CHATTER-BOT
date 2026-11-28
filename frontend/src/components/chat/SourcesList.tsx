import { useId, useState } from 'react'
import { ChevronDown, ExternalLink, FileText } from 'lucide-react'
import { cn } from '@/lib/cn'
import { formatDate } from '@/lib/dates'
import type { Citation } from '@/types/api'

interface Props {
  citations: Citation[]
  onOpenSource: (citation: Citation) => void
}

const CARD =
  'flex w-full items-start gap-2 rounded-xl border border-border bg-surface px-3 py-2 text-left transition-colors duration-150 ease-out hover:bg-hover'

function Badge({ n }: { n: number }) {
  return (
    <span
      aria-hidden="true"
      className="mt-0.5 inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-md bg-active px-1 text-[11px] font-medium text-primary"
    >
      {n}
    </span>
  )
}

function Card({ c, onOpenSource }: { c: Citation; onOpenSource: Props['onOpenSource'] }) {
  if (c.type === 'document') {
    return (
      <button type="button" className={CARD} onClick={() => onOpenSource(c)}>
        <Badge n={c.n} />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5 text-sm font-medium text-text">
            <FileText className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
            <span className="truncate">{c.filename ?? 'Document'}</span>
            {c.page !== null && (
              <span className="shrink-0 text-xs font-normal text-muted">p. {c.page}</span>
            )}
          </span>
          <span className="mt-0.5 line-clamp-2 block text-xs text-muted">{c.snippet}</span>
        </span>
      </button>
    )
  }
  const date = formatDate(c.published_at)
  const body = (
    <>
      <Badge n={c.n} />
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 block text-sm font-medium text-text">{c.title ?? c.url}</span>
        <span className="mt-0.5 block truncate text-xs text-muted">
          {[c.source, date].filter(Boolean).join(' · ')}
        </span>
      </span>
      <ExternalLink className="mt-1 h-3.5 w-3.5 shrink-0 text-muted" aria-hidden="true" />
    </>
  )
  return c.url ? (
    <a href={c.url} target="_blank" rel="noopener noreferrer" className={CARD}>
      {body}
    </a>
  ) : (
    <div className={CARD}>{body}</div>
  )
}

export function SourcesList({ citations, onOpenSource }: Props) {
  const [open, setOpen] = useState(false)
  const id = useId()
  if (!citations.length) return null
  return (
    <div className="mt-3">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
        className="inline-flex items-center gap-1 rounded-lg px-1 py-0.5 text-xs font-medium text-muted transition-colors duration-150 ease-out hover:bg-hover hover:text-text"
      >
        Sources ({citations.length})
        <ChevronDown
          className={cn('h-3.5 w-3.5 transition-transform duration-150', open && 'rotate-180')}
          aria-hidden="true"
        />
      </button>
      {open && (
        <ul id={id} className="mt-2 grid gap-2 sm:grid-cols-2">
          {citations.map((c) => (
            <li key={c.n} className="min-w-0">
              <Card c={c} onOpenSource={onOpenSource} />
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
