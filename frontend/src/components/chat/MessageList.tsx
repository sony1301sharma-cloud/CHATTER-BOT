import { AssistantMessage } from './AssistantMessage'
import { UserMessage } from './UserMessage'
import type { ChatMessage } from '@/stores/chat'
import type { Citation } from '@/types/api'

interface Props {
  messages: ChatMessage[]
  onFeedback: (message: ChatMessage, value: -1 | 0 | 1) => void
  /** Resend the last user text (regenerate or retry). */
  onResend: (text: string) => void
  onOpenSource: (citation: Citation) => void
}

export function MessageList({ messages, onFeedback, onResend, onOpenSource }: Props) {
  const lastUserText = (index: number): string => {
    for (let i = index; i >= 0; i--) {
      const m = messages[i]
      if (m?.role === 'user') return m.content
    }
    return ''
  }
  return (
    <ol className="space-y-6" aria-label="Conversation">
      {messages.map((m, i) => (
        <li key={m.id}>
          {m.role === 'user' ? (
            <UserMessage message={m} />
          ) : (
            <AssistantMessage
              message={m}
              isLast={i === messages.length - 1}
              onFeedback={onFeedback}
              onRegenerate={() => onResend(lastUserText(i))}
              onRetry={() => onResend(lastUserText(i))}
              onOpenSource={onOpenSource}
            />
          )}
        </li>
      ))}
    </ol>
  )
}
