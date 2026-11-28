import { create } from 'zustand'
import type { Citation, Message, MessageRole, MessageStatus } from '@/types/api'

/** Key used for a chat that has no server id yet. Re-keyed on the SSE `meta` event. */
export const NEW_CHAT_KEY = 'new'

export interface ToolCall {
  id: string
  name: string
  input: Record<string, unknown>
  status: 'running' | 'done'
  summary?: string | null
  sourceCount?: number
}

/** UI message shape: server messages and live (streaming) messages share it. */
export interface ChatMessage {
  id: string
  role: MessageRole
  content: string
  status: MessageStatus
  citations: Citation[]
  tools: ToolCall[]
  feedback: -1 | 0 | 1 | null
  /** Error text for a failed turn. */
  error?: string
  /** True for messages that exist only in the live store. */
  live?: boolean
}

export function fromServerMessage(m: Message): ChatMessage {
  return {
    id: m.id,
    role: m.role,
    content: m.content,
    status: m.status,
    citations: m.citations ?? [],
    tools: (m.tool_calls ?? []).map((t, i) => ({
      id: `${m.id}-tool-${i}`,
      name: t.name,
      input: t.input,
      status: 'done',
      summary: t.summary,
    })),
    feedback: m.feedback ?? null,
  }
}

interface ChatState {
  /** Live messages per conversation key (temp key for new chats). */
  chats: Record<string, ChatMessage[]>
  startTurn: (key: string, user: ChatMessage, assistant: ChatMessage) => void
  /** Apply a patch to the last message of a chat (the streaming assistant message). */
  updateLast: (key: string, fn: (m: ChatMessage) => ChatMessage) => void
  appendToLast: (key: string, delta: string) => void
  patchMessage: (key: string, id: string, patch: Partial<ChatMessage>) => void
  rekey: (from: string, to: string) => void
  /** Remove the last `count` messages (used by Retry / Regenerate). */
  dropLast: (key: string, count: number) => void
  clear: (key: string) => void
  reset: () => void
}

export const useChatStore = create<ChatState>((set) => ({
  chats: {},
  startTurn: (key, user, assistant) =>
    set((s) => ({ chats: { ...s.chats, [key]: [...(s.chats[key] ?? []), user, assistant] } })),
  updateLast: (key, fn) =>
    set((s) => {
      const list = s.chats[key]
      if (!list?.length) return s
      const last = list[list.length - 1]
      if (!last) return s
      return { chats: { ...s.chats, [key]: [...list.slice(0, -1), fn(last)] } }
    }),
  appendToLast: (key, delta) =>
    set((s) => {
      const list = s.chats[key]
      const last = list?.[list.length - 1]
      if (!list || !last) return s
      return {
        chats: {
          ...s.chats,
          [key]: [...list.slice(0, -1), { ...last, content: last.content + delta }],
        },
      }
    }),
  patchMessage: (key, id, patch) =>
    set((s) => {
      const list = s.chats[key]
      if (!list) return s
      return {
        chats: { ...s.chats, [key]: list.map((m) => (m.id === id ? { ...m, ...patch } : m)) },
      }
    }),
  rekey: (from, to) =>
    set((s) => {
      if (from === to || !s.chats[from]) return s
      const { [from]: moved, ...rest } = s.chats
      return { chats: { ...rest, [to]: [...(rest[to] ?? []), ...(moved ?? [])] } }
    }),
  dropLast: (key, count) =>
    set((s) => {
      const list = s.chats[key]
      if (!list) return s
      return { chats: { ...s.chats, [key]: list.slice(0, Math.max(0, list.length - count)) } }
    }),
  clear: (key) =>
    set((s) => {
      if (!(key in s.chats)) return s
      const { [key]: _removed, ...rest } = s.chats
      void _removed
      return { chats: rest }
    }),
  reset: () => set({ chats: {} }),
}))

/** Merge server messages with live ones (live wins on id collisions). */
export function mergeMessages(server: ChatMessage[], live: ChatMessage[]): ChatMessage[] {
  if (!live.length) return server
  const liveIds = new Set(live.map((m) => m.id))
  return [...server.filter((m) => !liveIds.has(m.id)), ...live]
}
