import { memo, useMemo } from 'react'
import { Sparkles } from 'lucide-react'
import { Markdown } from './Markdown'
import { MessageActions } from './MessageActions'
import { CitationChip } from './CitationChip'
import { SourcesList } from './SourcesList'
import { ToolChips } from './ToolChips'
import type { ChatMessage } from '@/stores/chat'
import type { Citation } from '@/types/api'

function ThinkingDots() {
  return (
    <div role="status" aria-label="Assistant is thinking" className="flex h-7 items-center gap-1">
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className="h-2 w-2 animate-dot rounded-full bg-primary"
          style={{ animationDelay: `${i * 0.2}s` }}
        />
      ))}
    </div>
  )
}

interface Props {
  message: ChatMessage
  isLast: boolean
  onFeedback: (message: ChatMessage, value: -1 | 0 | 1) => void
  onRegenerate: () => void
  onRetry: () => void
  /** Opens a document citation in the Source panel. */
  onOpenSource: (citation: Citation) => void
}

function AssistantMessageImpl({
  message,
  isLast,
  onFeedback,
  onRegenerate,
  onRetry,
  onOpenSource,
}: Props) {
  const streaming = message.status === 'streaming'
  const hasText = message.content.length > 0
  // `[n]` with no matching citation stays plain text.
  const renderCitation = useMemo(() => {
    const byN = new Map(message.citations.map((c) => [c.n, c]))
    return (n: number) => {
      const c = byN.get(n)
      return c ? <CitationChip citation={c} onOpenSource={onOpenSource} /> : `[${n}]`
    }
  }, [message.citations, onOpenSource])
  const finished = message.status === 'complete' || message.status === 'stopped'

  return (
    <div className="group/msg flex gap-3">
      <div
        aria-hidden="true"
        className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-active text-primary"
      >
        <Sparkles className="h-3.5 w-3.5" />
      </div>
      <div className="min-w-0 flex-1">
        <ToolChips tools={message.tools} />
        <div aria-live="polite" aria-busy={streaming}>
          {streaming && !hasText && <ThinkingDots />}
          {hasText && (
            <Markdown
              content={message.content}
              streaming={streaming}
              renderCitation={renderCitation}
            />
          )}
        </div>
        {finished && <SourcesList citations={message.citations} onOpenSource={onOpenSource} />}
        {message.status === 'stopped' && <p className="mt-2 text-xs text-muted">Stopped</p>}
        {message.status === 'error' && (
          <div
            role="alert"
            className="mt-2 flex items-center gap-2 rounded-xl bg-composer px-3 py-2 text-sm text-danger"
          >
            <span>Something went wrong.</span>
            <button
              type="button"
              onClick={onRetry}
              className="font-medium text-primary underline underline-offset-2 hover:text-primary-strong"
            >
              Retry
            </button>
          </div>
        )}
        {finished && hasText && (
          <MessageActions
            content={message.content}
            feedback={message.feedback}
            onFeedback={(v) => onFeedback(message, v)}
            onRegenerate={isLast ? onRegenerate : undefined}
          />
        )}
      </div>
    </div>
  )
}

export const AssistantMessage = memo(AssistantMessageImpl)
