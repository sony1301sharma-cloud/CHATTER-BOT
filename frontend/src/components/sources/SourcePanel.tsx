import { lazy, Suspense, useEffect, useRef } from 'react'
import { X } from 'lucide-react'
import { Spinner } from '@/components/ui/Spinner'
import { IconButton } from '@/components/ui/IconButton'
import { cn } from '@/lib/cn'
import type { Citation, Document } from '@/types/api'

const PdfSource = lazy(() => import('./PdfSource'))
const TextSource = lazy(() => import('./TextSource'))

interface Props {
  citation: Citation
  documents: Document[]
  /** Desktop: inline 420px column. Otherwise a full-screen sheet. */
  desktop: boolean
  onClose: () => void
}

const FOCUSABLE = 'a[href],button:not([disabled]),[tabindex]:not([tabindex="-1"])'

function isPdf(citation: Citation, doc: Document | undefined): boolean {
  if (doc?.mime_type) return doc.mime_type.includes('pdf')
  return (doc?.filename ?? citation.filename ?? '').toLowerCase().endsWith('.pdf')
}

export default function SourcePanel({ citation, documents, desktop, onClose }: Props) {
  const panel = useRef<HTMLElement | null>(null)
  const closeBtn = useRef<HTMLButtonElement | null>(null)
  const doc = documents.find((d) => d.id === citation.document_id)
  const filename = doc?.filename ?? citation.filename ?? 'Document'

  // Focus management: move focus in, return it to the opener on close.
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    closeBtn.current?.focus()
    return () => {
      if (previous && document.contains(previous)) previous.focus()
    }
  }, [])

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== 'Tab' || desktop || !panel.current) return
    const els = Array.from(panel.current.querySelectorAll<HTMLElement>(FOCUSABLE))
    const first = els[0]
    const last = els[els.length - 1]
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault()
      last?.focus()
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault()
      first?.focus()
    }
  }

  const loading = (
    <div className="flex justify-center p-8">
      <Spinner label="Loading source" />
    </div>
  )

  return (
    <aside
      ref={panel}
      aria-label={`Source: ${filename}`}
      role={desktop ? 'complementary' : 'dialog'}
      aria-modal={desktop ? undefined : true}
      onKeyDown={onKeyDown}
      className={cn(
        'z-40 flex flex-col bg-surface animate-slide-in',
        desktop ? 'h-full w-[420px] shrink-0 border-l border-border' : 'fixed inset-0 h-dvh w-full',
      )}
    >
      <header className="flex items-center gap-2 border-b border-border px-4 py-3">
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-semibold text-text" title={filename}>
            {filename}
          </h2>
          {citation.page !== null && <p className="text-xs text-muted">Page {citation.page}</p>}
        </div>
        <IconButton
          ref={closeBtn}
          aria-label="Close source panel"
          tooltip={false}
          onClick={onClose}
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </IconButton>
      </header>
      <Suspense fallback={loading}>
        {citation.document_id &&
          (isPdf(citation, doc) ? (
            <PdfSource
              key={`${citation.document_id}-${citation.page}-${citation.chunk_id}`}
              documentId={citation.document_id}
              page={citation.page}
              snippet={citation.snippet}
            />
          ) : (
            <div className="scroll-thin min-h-0 flex-1 overflow-y-auto">
              <TextSource
                documentId={citation.document_id}
                chunkId={citation.chunk_id}
                snippet={citation.snippet}
              />
            </div>
          ))}
      </Suspense>
    </aside>
  )
}
