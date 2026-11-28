import { useCallback, useEffect, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQueries, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { api, ApiError } from '@/lib/api'
import { uploadDocument, validateFile } from '@/lib/upload'
import { useUploads } from '@/stores/uploads'
import type { ConversationDetail, ConversationSummary, Document } from '@/types/api'
import { conversationKey, conversationsKey, useConversation } from './queries'

export interface AttachmentItem {
  id: string
  filename: string
  state: 'uploading' | 'processing' | 'ready' | 'failed'
  /** 0-100, only while uploading. */
  progress?: number
  error?: string | null
  /** True when this is an in-flight upload (not yet a server document). */
  upload: boolean
}

const aborters = new Map<string, AbortController>()
let uploadCounter = 0

function patchDocument(qc: QueryClient, conversationId: string, doc: Document): void {
  qc.setQueryData<ConversationDetail>(conversationKey(conversationId), (c) => {
    if (!c) return c
    const exists = c.documents.some((d) => d.id === doc.id)
    return {
      ...c,
      documents: exists
        ? c.documents.map((d) => (d.id === doc.id ? doc : d))
        : [...c.documents, doc],
    }
  })
}

async function runUpload(
  qc: QueryClient,
  file: File,
  conversationId: string,
  uploadId: string,
): Promise<void> {
  const uploads = useUploads.getState()
  const controller = new AbortController()
  aborters.set(uploadId, controller)
  try {
    const doc = await uploadDocument(
      file,
      conversationId,
      (progress) => useUploads.getState().patch(uploadId, { progress }),
      controller.signal,
    )
    if (qc.getQueryData(conversationKey(conversationId))) {
      patchDocument(qc, conversationId, doc)
      uploads.remove(uploadId)
      void qc.invalidateQueries({ queryKey: conversationKey(conversationId) })
    } else {
      await qc.invalidateQueries({ queryKey: conversationKey(conversationId) })
      uploads.remove(uploadId)
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      uploads.remove(uploadId)
      return
    }
    const message = err instanceof ApiError ? err.message : 'Upload failed.'
    uploads.patch(uploadId, { status: 'failed', error: message })
    toast.error(`${file.name}: ${message}`)
  } finally {
    aborters.delete(uploadId)
  }
}

/** Validates, uploads (creating the conversation first when needed). */
export async function startUploads(
  qc: QueryClient,
  navigate: (to: string, opts?: { replace?: boolean }) => void,
  files: File[],
  conversationId: string | undefined,
): Promise<void> {
  const accepted: File[] = []
  for (const f of files) {
    const problem = validateFile(f)
    if (problem) toast.error(problem)
    else accepted.push(f)
  }
  if (!accepted.length) return

  let id = conversationId
  if (!id) {
    try {
      const c = await api.post<ConversationSummary>('/api/conversations', {})
      id = c.id
      void qc.invalidateQueries({ queryKey: conversationsKey })
      navigate(`/c/${id}`, { replace: true })
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not start a conversation.')
      return
    }
  }
  const convId = id
  await Promise.all(
    accepted.map((file) => {
      const uploadId = `upload-${Date.now()}-${uploadCounter++}`
      useUploads.getState().add({
        id: uploadId,
        conversationId: convId,
        filename: file.name,
        progress: 0,
        status: 'uploading',
      })
      return runUpload(qc, file, convId, uploadId)
    }),
  )
}

export function useAttachments(conversationId: string | undefined) {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const convo = useConversation(conversationId)
  const uploads = useUploads((s) => s.items)

  const docs = convo.data?.documents
  const processing = useMemo(() => (docs ?? []).filter((d) => d.status === 'processing'), [docs])

  // Poll processing documents every 2 s until ready/failed.
  const polls = useQueries({
    queries: processing.map((d) => ({
      queryKey: ['document', d.id],
      queryFn: ({ signal }: { signal?: AbortSignal }) =>
        api.get<Document>(`/api/documents/${d.id}`, signal),
      refetchInterval: (q: { state: { data: Document | undefined } }) =>
        q.state.data && q.state.data.status !== 'processing' ? false : 2000,
    })),
  })
  useEffect(() => {
    if (!conversationId) return
    for (const p of polls) {
      if (p.data && p.data.status !== 'processing') patchDocument(qc, conversationId, p.data)
    }
  }, [polls, qc, conversationId])

  const items = useMemo<AttachmentItem[]>(() => {
    const fromDocs: AttachmentItem[] = (docs ?? []).map((d) => ({
      id: d.id,
      filename: d.filename,
      state: d.status === 'ready' ? 'ready' : d.status === 'failed' ? 'failed' : 'processing',
      error: d.error,
      upload: false,
    }))
    const fromUploads: AttachmentItem[] = uploads
      .filter((u) => u.conversationId === conversationId)
      .map((u) => ({
        id: u.id,
        filename: u.filename,
        state: u.status === 'failed' ? 'failed' : 'uploading',
        progress: u.progress,
        error: u.error,
        upload: true,
      }))
    return [...fromDocs, ...fromUploads]
  }, [docs, uploads, conversationId])

  const hasPending = items.some((i) => i.state === 'uploading' || i.state === 'processing')

  const addFiles = useCallback(
    (files: File[]) => startUploads(qc, navigate, files, conversationId),
    [qc, navigate, conversationId],
  )

  const remove = useCallback(
    async (item: AttachmentItem) => {
      if (item.upload) {
        aborters.get(item.id)?.abort()
        useUploads.getState().remove(item.id)
        return
      }
      if (!conversationId) return
      const key = conversationKey(conversationId)
      const prev = qc.getQueryData<ConversationDetail>(key)
      qc.setQueryData<ConversationDetail>(key, (c) =>
        c ? { ...c, documents: c.documents.filter((d) => d.id !== item.id) } : c,
      )
      try {
        await api.delete(`/api/conversations/${conversationId}/documents/${item.id}`)
      } catch (err) {
        if (prev) qc.setQueryData(key, prev)
        toast.error(err instanceof ApiError ? err.message : 'Could not remove the file.')
      }
    },
    [qc, conversationId],
  )

  return { items, hasPending, addFiles, remove, documents: docs ?? [] }
}
