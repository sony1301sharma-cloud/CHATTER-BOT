import type { ChatMessage } from '@/stores/chat'

export function UserMessage({ message }: { message: ChatMessage }) {
  return (
    <div className="flex justify-end">
      <div className="max-w-[80%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-active px-4 py-2.5 text-text">
        {message.content}
      </div>
    </div>
  )
}
