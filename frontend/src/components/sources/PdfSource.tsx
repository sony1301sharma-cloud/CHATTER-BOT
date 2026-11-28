import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Document, Page, pdfjs } from 'react-pdf'
import { useQuery } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import 'react-pdf/dist/Page/TextLayer.css'
import { authFetch, toApiError } from '@/lib/api'
import { highlightItemHtml, needleOf } from '@/lib/highlight'
import { Spinner } from '@/components/ui/Spinner'
import { IconButton } from '@/components/ui/IconButton'

pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url,
).toString()

interface Props {
  documentId: string
  page: number | null
  snippet: string
}

export default function PdfSource({ documentId, page, snippet }: Props) {
  const file = useQuery({
    queryKey: ['doc-file', documentId],
    // Fetched as a blob so the Authorization header (and refresh-on-401) is applied.
    queryFn: async () => {
      const res = await authFetch(`/api/documents/${documentId}/file`)
      if (!res.ok) throw await toApiError(res)
      return res.blob()
    },
    staleTime: Infinity,
    gcTime: 5 * 60_000,
  })

  const [current, setCurrent] = useState(Math.max(1, page ?? 1))
  const [numPages, setNumPages] = useState<number | null>(null)
  const [width, setWidth] = useState(360)
  const wrap = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const el = wrap.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(([entry]) => {
      if (entry) setWidth(Math.max(200, Math.floor(entry.contentRect.width) - 24))
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const needle = useMemo(() => needleOf(snippet), [snippet])
  const textRenderer = useCallback(
    ({ str }: { str: string }) => highlightItemHtml(str, needle),
    [needle],
  )
  const revealMark = useCallback(() => {
    wrap.current
      ?.querySelector<HTMLElement>('.pdf-mark')
      ?.scrollIntoView({ block: 'center', behavior: 'auto' })
  }, [])

  const total = numPages ?? current
  const go = (delta: number) => setCurrent((p) => Math.min(Math.max(1, p + delta), total))

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-center gap-2 border-b border-border px-3 py-1.5">
        <IconButton aria-label="Previous page" onClick={() => go(-1)} disabled={current <= 1}>
          <ChevronLeft className="h-5 w-5" aria-hidden="true" />
        </IconButton>
        <span
          className="min-w-[7rem] text-center text-sm tabular-nums text-muted"
          aria-live="polite"
        >
          Page {current} of {numPages ?? '…'}
        </span>
        <IconButton
          aria-label="Next page"
          onClick={() => go(1)}
          disabled={numPages === null || current >= numPages}
        >
          <ChevronRight className="h-5 w-5" aria-hidden="true" />
        </IconButton>
      </div>
      <div ref={wrap} className="scroll-thin min-h-0 flex-1 overflow-auto bg-sidebar p-3">
        {file.isPending && (
          <div className="flex justify-center p-8">
            <Spinner label="Loading document" />
          </div>
        )}
        {file.isError && (
          <div className="space-y-2 text-sm">
            <p role="alert" className="text-danger">
              Could not load the PDF.
            </p>
            <p className="text-muted">{snippet}</p>
          </div>
        )}
        {file.data && (
          <Document
            file={file.data}
            loading={
              <div className="flex justify-center p-8">
                <Spinner label="Rendering PDF" />
              </div>
            }
            error={<p className="text-sm text-danger">This PDF could not be displayed.</p>}
            onLoadSuccess={({ numPages: n }) => {
              setNumPages(n)
              setCurrent((p) => Math.min(p, n))
            }}
          >
            <Page
              pageNumber={current}
              width={width}
              renderAnnotationLayer={false}
              customTextRenderer={textRenderer}
              onRenderTextLayerSuccess={revealMark}
              className="mx-auto overflow-hidden rounded-lg bg-surface shadow-soft"
            />
          </Document>
        )}
      </div>
    </div>
  )
}
