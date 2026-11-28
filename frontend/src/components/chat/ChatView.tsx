import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowDown, FileUp } from 'lucide-react'
import { Composer, type ComposerHandle } from './Composer'
import { EmptyState } from './EmptyState'
import { MessageList } from './MessageList'
import { AttachmentChips } from './AttachmentChips'
import { useConversation, useFeedback } from '@/hooks/queries'
import { useAttachments } from '@/hooks/useAttachments'
import { useIsDesktop } from '@/hooks/useIsDesktop'
import { ACCEPT_ATTR } from '@/lib/upload'
import type { Citation } from '@/types/api'
import { isStreaming, useSendMessage } from '@/hooks/useSendMessage'
import { ApiError } from '@/lib/api'
import {
  fromServerMessage,
  mergeMessages,
  NEW_CHAT_KEY,
  useChatStore,
  type ChatMessage,
} from '@/stores/chat'

const EMPTY: ChatMessage[] = []

// Heavy (react-pdf / pdf.js): loaded only when a source is opened.
const SourcePanel = lazy(() => import('@/components/sources/SourcePanel'))

function hasFiles(e: React.DragEvent): boolean {
  return Array.from(e.dataTransfer?.types ?? []).includes('Files')
}

function MessageSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading messages">
      <div className="flex justify-end">
        <div className="h-10 w-1/2 animate-pulse rounded-2xl bg-hover" />
      </div>
      <div className="flex gap-3">
        <div className="h-6 w-6 shrink-0 animate-pulse rounded-full bg-hover" />
        <div className="flex-1 space-y-2">
          <div className="h-4 w-11/12 animate-pulse rounded bg-hover" />
          <div className="h-4 w-4/5 animate-pulse rounded bg-hover" />
          <div className="h-4 w-2/3 animate-pulse rounded bg-hover" />
        </div>
      </div>
    </div>
  )
}

export function ChatView() {
  const { conversationId } = useParams()
  const key = conversationId ?? NEW_CHAT_KEY
  const convo = useConversation(conversationId)
  const live = useChatStore((s) => s.chats[key]) ?? EMPTY
  const { send, resend, stop } = useSendMessage()
  const feedback = useFeedback(conversationId)
  const desktop = useIsDesktop()
  const attach = useAttachments(conversationId)

  // ---- source panel ----
  const [source, setSource] = useState<{ key: string; citation: Citation } | null>(null)
  const openSource = source && source.key === key ? source.citation : null
  const onOpenSource = useCallback((citation: Citation) => setSource({ key, citation }), [key])
  const closeSource = useCallback(() => setSource(null), [])

  // ---- attachments: picker + drag and drop ----
  const fileInput = useRef<HTMLInputElement | null>(null)
  const [dragging, setDragging] = useState(false)
  const dragDepth = useRef(0)
  const onFiles = (list: FileList | null) => {
    if (list?.length) void attach.addFiles(Array.from(list))
  }

  const messages = useMemo(
    () => mergeMessages((convo.data?.messages ?? []).map(fromServerMessage), live),
    [convo.data, live],
  )
  const streaming = live.some((m) => m.status === 'streaming') || isStreaming(key)

  // document title
  const title = convo.data?.title
  useEffect(() => {
    document.title = conversationId && title ? `${title} – Chatter` : 'Chatter'
    return () => {
      document.title = 'Chatter'
    }
  }, [conversationId, title])

  // ---- auto-scroll ----
  const scroller = useRef<HTMLDivElement | null>(null)
  const pinned = useRef(true)
  const [jump, setJump] = useState<{ key: string; show: boolean }>({ key, show: false })
  const showJump = jump.key === key && jump.show

  const scrollToBottom = useCallback((smooth = false) => {
    const el = scroller.current
    if (!el) return
    el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' })
  }, [])

  const onScroll = () => {
    const el = scroller.current
    if (!el) return
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80
    pinned.current = atBottom
    setJump({ key, show: !atBottom })
  }

  useLayoutEffect(() => {
    if (pinned.current) scrollToBottom()
  }, [messages, scrollToBottom])

  // switching conversations: start pinned
  useEffect(() => {
    pinned.current = true
  }, [key])

  // ---- sending ----
  const composer = useRef<ComposerHandle | null>(null)
  const submit = useCallback(
    (text: string) => {
      pinned.current = true
      void send(key, text)
    },
    [send, key],
  )
  const onResend = useCallback(
    (text: string) => {
      pinned.current = true
      void resend(key, text)
    },
    [resend, key],
  )

  // shortcuts: "/" focuses composer, Esc stops streaming
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)
      if (e.key === '/' && !typing && !e.ctrlKey && !e.metaKey) {
        e.preventDefault()
        composer.current?.focus()
      } else if (e.key === 'Escape') {
        if (openSource) closeSource()
        else if (isStreaming(key)) stop(key)
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [key, stop, openSource, closeSource])

  const onFeedback = useCallback(
    (m: ChatMessage, value: -1 | 0 | 1) => {
      useChatStore.getState().patchMessage(key, m.id, { feedback: value })
      feedback.mutate({ messageId: m.id, value })
    },
    [feedback, key],
  )

  const notFound =
    conversationId && convo.error instanceof ApiError && convo.error.status === 404 && !live.length
  const loadFailed = Boolean(conversationId) && convo.isError && !notFound && !live.length
  const loading = Boolean(conversationId) && convo.isPending && !live.length

  return (
    <div className="flex min-h-0 flex-1">
      <div
        className="relative flex min-h-0 min-w-0 flex-1 flex-col"
        onDragEnter={(e) => {
          if (!hasFiles(e)) return
          dragDepth.current += 1
          setDragging(true)
        }}
        onDragOver={(e) => {
          if (hasFiles(e)) e.preventDefault()
        }}
        onDragLeave={(e) => {
          if (!hasFiles(e)) return
          dragDepth.current = Math.max(0, dragDepth.current - 1)
          if (dragDepth.current === 0) setDragging(false)
        }}
        onDrop={(e) => {
          if (!hasFiles(e)) return
          e.preventDefault()
          dragDepth.current = 0
          setDragging(false)
          onFiles(e.dataTransfer.files)
        }}
      >
        {dragging && (
          <div
            aria-hidden="true"
            data-testid="drop-overlay"
            className="pointer-events-none absolute inset-2 z-30 flex items-center justify-center rounded-2xl border-2 border-dashed border-primary bg-active/80 animate-fade-in"
          >
            <div className="flex flex-col items-center gap-2 text-primary">
              <FileUp className="h-8 w-8" />
              <p className="text-base font-medium">Drop files to add to this chat</p>
            </div>
          </div>
        )}
        <div
          ref={scroller}
          onScroll={onScroll}
          className="scroll-thin min-h-0 flex-1 overflow-y-auto"
        >
          {notFound ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 px-4 text-center">
              <h1 className="text-xl font-semibold text-primary">Conversation not found</h1>
              <Link to="/" className="text-sm text-primary underline">
                Start a new chat
              </Link>
            </div>
          ) : loadFailed ? (
            <div
              role="alert"
              className="flex h-full flex-col items-center justify-center gap-2 px-4 text-center"
            >
              <h1 className="text-xl font-semibold text-primary">
                Could not load this conversation
              </h1>
              <button
                type="button"
                onClick={() => void convo.refetch()}
                className="text-sm text-primary underline"
              >
                Try again
              </button>
            </div>
          ) : loading ? (
            <div className="mx-auto w-full max-w-[760px] px-4 pb-6 pt-16">
              <MessageSkeleton />
            </div>
          ) : messages.length === 0 ? (
            <EmptyState onPick={submit} />
          ) : (
            <div className="mx-auto w-full max-w-[760px] px-4 pb-6 pt-16">
              <MessageList
                messages={messages}
                onFeedback={onFeedback}
                onResend={onResend}
                onOpenSource={onOpenSource}
              />
            </div>
          )}
        </div>

        <div className="relative mx-auto w-full max-w-[760px] shrink-0 px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-2">
          {showJump && messages.length > 0 && (
            <button
              type="button"
              aria-label="Jump to latest message"
              onClick={() => {
                pinned.current = true
                scrollToBottom(true)
              }}
              className="absolute -top-10 left-1/2 flex h-9 w-9 -translate-x-1/2 items-center justify-center rounded-full border border-border bg-surface text-muted shadow-soft transition-colors duration-150 hover:bg-hover hover:text-text"
            >
              <ArrowDown className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
          <input
            ref={fileInput}
            type="file"
            multiple
            hidden
            accept={ACCEPT_ATTR}
            aria-label="Choose files to attach"
            data-testid="file-input"
            onChange={(e) => {
              onFiles(e.target.files)
              e.target.value = ''
            }}
          />
          <Composer
            ref={composer}
            onSend={submit}
            onStop={() => stop(key)}
            streaming={streaming}
            onAttach={() => fileInput.current?.click()}
            attachments={
              attach.items.length ? (
                <AttachmentChips items={attach.items} onRemove={(i) => void attach.remove(i)} />
              ) : undefined
            }
            hint={
              attach.hasPending
                ? "Some files are still processing — answers won't include them yet."
                : undefined
            }
          />
        </div>
      </div>
      {openSource && (
        <Suspense fallback={null}>
          <SourcePanel
            citation={openSource}
            documents={attach.documents}
            desktop={desktop}
            onClose={closeSource}
          />
        </Suspense>
      )}
    </div>
  )
}
