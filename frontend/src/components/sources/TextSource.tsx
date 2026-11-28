import { useEffect, useRef } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { splitAroundSnippet } from '@/lib/highlight'
import { Spinner } from '@/components/ui/Spinner'
import type { ChunkResponse } from '@/types/api'

interface Props {
  documentId: string
  chunkId: string | null
  snippet: string
}

export default function TextSource({ documentId, chunkId, snippet }: Props) {
  const q = useQuery({
    queryKey: ['chunk', documentId, chunkId],
    queryFn: ({ signal }) =>
      api.get<ChunkResponse>(`/api/documents/${documentId}/chunks/${chunkId}`, signal),
    enabled: Boolean(chunkId),
    staleTime: Infinity,
  })
  const markRef = useRef<HTMLElement | null>(null)
  useEffect(() => {
    markRef.current?.scrollIntoView?.({ block: 'center' })
  }, [q.data])

  if (!chunkId) {
    return <p className="p-4 text-sm text-muted">{snippet}</p>
  }
  if (q.isPending) {
    return (
      <div className="flex justify-center p-8">
        <Spinner label="Loading source" />
      </div>
    )
  }
  if (q.isError) {
    return (
      <div className="space-y-2 p-4 text-sm">
        <p role="alert" className="text-danger">
          Could not load the full passage.
        </p>
        <p className="text-muted">{snippet}</p>
      </div>
    )
  }
  const parts = splitAroundSnippet(q.data.content, snippet)
  return (
    <div className="whitespace-pre-wrap break-words p-4 text-sm leading-relaxed text-text">
      {parts ? (
        <>
          {parts.before}
          <mark ref={markRef} className="rounded bg-primary/25 px-0.5 text-text">
            {parts.match}
          </mark>
          {parts.after}
        </>
      ) : (
        q.data.content
      )}
    </div>
  )
}
