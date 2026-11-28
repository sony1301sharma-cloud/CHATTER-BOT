import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
} from '@tanstack/react-query'
import { api } from '@/lib/api'
import type {
  ConversationDetail,
  ConversationPage,
  ConversationSummary,
  HealthResponse,
} from '@/types/api'

export const conversationsKey = ['conversations'] as const
export const conversationKey = (id: string) => ['conversation', id] as const

export const conversationQueryOptions = (id: string) => ({
  queryKey: conversationKey(id),
  queryFn: ({ signal }: { signal?: AbortSignal }) =>
    api.get<ConversationDetail>(`/api/conversations/${id}`, signal),
})

export function useConversations() {
  return useInfiniteQuery({
    queryKey: conversationsKey,
    initialPageParam: '' as string,
    queryFn: ({ pageParam, signal }) => {
      const qs = new URLSearchParams({ limit: '30' })
      if (pageParam) qs.set('cursor', pageParam)
      return api.get<ConversationPage>(`/api/conversations?${qs.toString()}`, signal)
    },
    getNextPageParam: (last) => last.next_cursor ?? undefined,
  })
}

export function useConversation(id: string | undefined) {
  return useQuery({
    ...conversationQueryOptions(id ?? ''),
    enabled: Boolean(id),
    retry: (count, err) =>
      !(err instanceof Error && 'status' in err && err.status === 404) && count < 2,
  })
}

export function useHealth() {
  return useQuery({
    queryKey: ['health'],
    queryFn: () => api.get<HealthResponse>('/api/health'),
    staleTime: 5 * 60_000,
    retry: false,
  })
}

type ListCache = InfiniteData<ConversationPage, string>

export function patchConversationTitle(
  cache: ListCache | undefined,
  id: string,
  title: string,
): ListCache | undefined {
  if (!cache) return cache
  return {
    ...cache,
    pages: cache.pages.map((p) => ({
      ...p,
      items: p.items.map((c: ConversationSummary) => (c.id === id ? { ...c, title } : c)),
    })),
  }
}

export function useRenameConversation() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, title }: { id: string; title: string }) =>
      api.patch<ConversationSummary>(`/api/conversations/${id}`, { title }),
    onMutate: async ({ id, title }) => {
      await qc.cancelQueries({ queryKey: conversationsKey })
      const prev = qc.getQueryData<ListCache>(conversationsKey)
      qc.setQueryData<ListCache>(conversationsKey, (c) => patchConversationTitle(c, id, title))
      return { prev }
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(conversationsKey, ctx.prev)
    },
    onSettled: (_d, _e, { id }) => {
      void qc.invalidateQueries({ queryKey: conversationsKey })
      void qc.invalidateQueries({ queryKey: conversationKey(id) })
    },
  })
}

export function useDeleteConversation() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api.delete(`/api/conversations/${id}`),
    onSuccess: (_d, id) => {
      qc.removeQueries({ queryKey: conversationKey(id) })
      void qc.invalidateQueries({ queryKey: conversationsKey })
    },
  })
}

export function useFeedback(conversationId: string | undefined) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ messageId, value }: { messageId: string; value: -1 | 0 | 1 }) =>
      api.post<void>(`/api/messages/${messageId}/feedback`, { value }),
    onMutate: ({ messageId, value }) => {
      if (!conversationId) return
      qc.setQueryData<ConversationDetail>(conversationKey(conversationId), (c) =>
        c
          ? {
              ...c,
              messages: c.messages.map((m) => (m.id === messageId ? { ...m, feedback: value } : m)),
            }
          : c,
      )
    },
  })
}
