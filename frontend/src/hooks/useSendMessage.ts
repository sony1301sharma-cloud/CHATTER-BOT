import { useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQueryClient, type InfiniteData, type QueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ApiError } from '@/lib/api'
import { streamChat } from '@/lib/sse'
import { NEW_CHAT_KEY, useChatStore, type ChatMessage } from '@/stores/chat'
import type { ConversationPage } from '@/types/api'
import {
  conversationKey,
  conversationQueryOptions,
  conversationsKey,
  patchConversationTitle,
} from './queries'

/** One AbortController per active stream, keyed by chat key. Lives outside React. */
const controllers = new Map<string, AbortController>()

export function stopStream(key: string): void {
  controllers.get(key)?.abort()
}

export function isStreaming(key: string): boolean {
  return controllers.has(key)
}

const raf: (cb: () => void) => number =
  typeof requestAnimationFrame === 'function'
    ? (cb) => requestAnimationFrame(cb)
    : (cb) => window.setTimeout(cb, 16)

let tmpCounter = 0
const tmpId = (p: string) => `${p}-${Date.now()}-${tmpCounter++}`

function newMessage(role: 'user' | 'assistant', content: string): ChatMessage {
  return {
    id: tmpId(role),
    role,
    content,
    status: role === 'user' ? 'complete' : 'streaming',
    citations: [],
    tools: [],
    feedback: null,
    live: true,
  }
}

interface RunArgs {
  key: string
  content: string
  qc: QueryClient
  navigate: (to: string, opts?: { replace?: boolean }) => void
}

async function run({ key: initialKey, content, qc, navigate }: RunArgs): Promise<void> {
  const store = useChatStore.getState()
  let key = initialKey
  store.startTurn(key, newMessage('user', content), newMessage('assistant', ''))

  const controller = new AbortController()
  controllers.set(key, controller)

  // rAF-batched token appends
  let pending = ''
  let scheduled = false
  const flush = () => {
    scheduled = false
    if (!pending) return
    const d = pending
    pending = ''
    useChatStore.getState().appendToLast(key, d)
  }
  const queueToken = (d: string) => {
    pending += d
    if (!scheduled) {
      scheduled = true
      raf(flush)
    }
  }

  let conversationId: string | undefined = initialKey === NEW_CHAT_KEY ? undefined : initialKey
  let failed = false
  const update = (fn: (m: ChatMessage) => ChatMessage) =>
    useChatStore.getState().updateLast(key, fn)

  try {
    for await (const ev of streamChat(
      { conversation_id: conversationId, content },
      controller.signal,
    )) {
      switch (ev.event) {
        case 'meta': {
          const { conversation_id, user_message_id, assistant_message_id } = ev.data
          const s = useChatStore.getState()
          // swap temp ids for real ones
          const list = s.chats[key] ?? []
          const u = list[list.length - 2]
          const a = list[list.length - 1]
          if (u) s.patchMessage(key, u.id, { id: user_message_id })
          if (a) s.patchMessage(key, a.id, { id: assistant_message_id })
          if (conversationId !== conversation_id) {
            controllers.delete(key)
            s.rekey(key, conversation_id)
            key = conversation_id
            controllers.set(key, controller)
            conversationId = conversation_id
            navigate(`/c/${conversation_id}`, { replace: true })
          }
          break
        }
        case 'tool_start':
          update((m) => ({
            ...m,
            tools: [
              ...m.tools,
              { id: ev.data.id, name: ev.data.name, input: ev.data.input, status: 'running' },
            ],
          }))
          break
        case 'tool_end':
          update((m) => ({
            ...m,
            tools: m.tools.map((t) =>
              t.id === ev.data.id
                ? {
                    ...t,
                    status: 'done',
                    summary: ev.data.summary,
                    sourceCount: ev.data.source_count,
                  }
                : t,
            ),
          }))
          break
        case 'token':
          queueToken(ev.data.delta)
          break
        case 'citations':
          flush()
          update((m) => ({ ...m, citations: ev.data.items }))
          break
        case 'title': {
          const { conversation_id, title } = ev.data
          qc.setQueryData<InfiniteData<ConversationPage, string>>(conversationsKey, (c) =>
            patchConversationTitle(c, conversation_id, title),
          )
          void qc.invalidateQueries({ queryKey: conversationsKey })
          break
        }
        case 'done':
          pending = ''
          update((m) => ({
            ...m,
            content: ev.data.final_content,
            status: ev.data.status === 'stopped' ? 'stopped' : 'complete',
          }))
          break
        case 'error':
          flush()
          failed = true
          update((m) => ({ ...m, status: 'error', error: ev.data.message }))
          toast.error(ev.data.message || 'Something went wrong.')
          break
      }
    }
    flush()
    // stream ended without `done`/`error` (e.g. connection dropped)
    if (controller.signal.aborted) {
      update((m) => (m.status === 'streaming' ? { ...m, status: 'stopped' } : m))
    } else {
      update((m) =>
        m.status === 'streaming' ? { ...m, status: 'error', error: 'Connection lost.' } : m,
      )
    }
    if (useChatStore.getState().chats[key]?.at(-1)?.status === 'error') failed = true
  } catch (err) {
    flush()
    if (controller.signal.aborted) {
      update((m) => ({ ...m, status: 'stopped' }))
    } else {
      failed = true
      const message = err instanceof ApiError ? err.message : 'Something went wrong.'
      update((m) => ({ ...m, status: 'error', error: message }))
      toast.error(message)
    }
  } finally {
    controllers.delete(key)
  }

  // sync with the server, then drop the live copy (unless it failed and server may not have it)
  try {
    void qc.invalidateQueries({ queryKey: conversationsKey })
    if (conversationId && !failed) {
      await qc.fetchQuery({ ...conversationQueryOptions(conversationId), staleTime: 0 })
      useChatStore.getState().clear(conversationId)
    } else if (conversationId) {
      void qc.invalidateQueries({ queryKey: conversationKey(conversationId) })
    }
  } catch {
    /* keep live copy if refetch fails */
  }
}

export function useSendMessage() {
  const qc = useQueryClient()
  const navigate = useNavigate()

  const send = useCallback(
    (key: string, content: string) => {
      const text = content.trim()
      if (!text || isStreaming(key)) return Promise.resolve()
      return run({ key, content: text, qc, navigate })
    },
    [qc, navigate],
  )

  /** Retry a failed turn or regenerate the last answer: drop the live pair and resend. */
  const resend = useCallback(
    (key: string, content: string) => {
      const live = useChatStore.getState().chats[key] ?? []
      if (live.length >= 2) useChatStore.getState().dropLast(key, 2)
      return send(key, content)
    },
    [send],
  )

  return { send, resend, stop: stopStream }
}
