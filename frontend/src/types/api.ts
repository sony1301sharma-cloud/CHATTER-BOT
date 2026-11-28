export interface User {
  id: string
  email: string
  display_name: string
  created_at: string
}

export interface AuthResponse {
  access_token: string
  user: User
}

export interface ConversationSummary {
  id: string
  title: string
  updated_at: string
}

export interface ConversationPage {
  items: ConversationSummary[]
  next_cursor: string | null
}

export type DocumentStatus = 'processing' | 'ready' | 'failed'

export interface Document {
  id: string
  filename: string
  mime_type: string
  size_bytes: number
  page_count: number | null
  status: DocumentStatus
  error: string | null
  created_at: string
}

export interface Citation {
  n: number
  type: 'document' | 'web'
  document_id: string | null
  chunk_id: string | null
  filename: string | null
  page: number | null
  snippet: string
  title: string | null
  url: string | null
  source: string | null
  published_at: string | null
}

export type MessageRole = 'user' | 'assistant'
export type MessageStatus = 'streaming' | 'complete' | 'stopped' | 'error'

export interface PersistedToolCall {
  name: string
  input: Record<string, unknown>
  summary: string | null
}

export interface Message {
  id: string
  role: MessageRole
  content: string
  status: MessageStatus
  citations: Citation[]
  tool_calls: PersistedToolCall[]
  feedback: -1 | 0 | 1 | null
  created_at: string
}

export interface ConversationDetail {
  id: string
  title: string
  created_at: string
  updated_at: string
  documents: Document[]
  messages: Message[]
}

export interface HealthResponse {
  status: string
  db: string
  version: string
  model: string
}

export interface ChunkResponse {
  id: string
  page: number | null
  content: string
}

export interface ChatStreamBody {
  conversation_id?: string
  content: string
}

// ---- SSE events ----
export type SseEvent =
  | {
      event: 'meta'
      data: { conversation_id: string; user_message_id: string; assistant_message_id: string }
    }
  | { event: 'tool_start'; data: { id: string; name: string; input: Record<string, unknown> } }
  | {
      event: 'tool_end'
      data: { id: string; name: string; summary: string; source_count: number }
    }
  | { event: 'token'; data: { delta: string } }
  | { event: 'citations'; data: { items: Citation[] } }
  | { event: 'title'; data: { conversation_id: string; title: string } }
  | {
      event: 'done'
      data: {
        assistant_message_id: string
        final_content: string
        model: string
        latency_ms: number
        input_tokens: number
        output_tokens: number
        status: MessageStatus
      }
    }
  | { event: 'error'; data: { code: string; message: string } }

export type SseEventName = SseEvent['event']
