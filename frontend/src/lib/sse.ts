import { authFetch, toApiError } from '@/lib/api'
import type { ChatStreamBody, SseEvent, SseEventName } from '@/types/api'

export interface RawSseEvent {
  event: string
  data: string
}

function flushBlock(block: string): RawSseEvent | null {
  let event = 'message'
  const data: string[] = []
  for (const line of block.split('\n')) {
    if (line === '' || line.startsWith(':')) continue
    const idx = line.indexOf(':')
    const field = idx === -1 ? line : line.slice(0, idx)
    let value = idx === -1 ? '' : line.slice(idx + 1)
    if (value.startsWith(' ')) value = value.slice(1)
    if (field === 'event') event = value
    else if (field === 'data') data.push(value)
  }
  return data.length ? { event, data: data.join('\n') } : null
}

/** Parses an SSE byte stream into raw events. Handles chunk splits, multi-line data, comments. */
export async function* parseSse(
  stream: ReadableStream<Uint8Array>,
  signal?: AbortSignal,
): AsyncGenerator<RawSseEvent> {
  const reader = stream.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  const onAbort = () => void reader.cancel().catch(() => undefined)
  signal?.addEventListener('abort', onAbort)

  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n?/g, '\n')
      let sep: number
      while ((sep = buffer.indexOf('\n\n')) !== -1) {
        const ev = flushBlock(buffer.slice(0, sep))
        buffer = buffer.slice(sep + 2)
        if (ev) yield ev
      }
    }
    buffer += decoder.decode().replace(/\r\n?/g, '\n')
    if (buffer.trim()) {
      const ev = flushBlock(buffer)
      if (ev) yield ev
    }
  } finally {
    signal?.removeEventListener('abort', onAbort)
    reader.releaseLock()
  }
}

const KNOWN: SseEventName[] = [
  'meta',
  'tool_start',
  'tool_end',
  'token',
  'citations',
  'title',
  'done',
  'error',
]

export async function* streamChat(
  body: ChatStreamBody,
  signal?: AbortSignal,
): AsyncGenerator<SseEvent> {
  const res = await authFetch('/api/chat/stream', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
    body: JSON.stringify(body),
    signal,
  })
  if (!res.ok) throw await toApiError(res)
  if (!res.body) throw new Error('Empty response body')
  for await (const raw of parseSse(res.body, signal)) {
    if (!KNOWN.includes(raw.event as SseEventName)) continue
    try {
      yield { event: raw.event, data: JSON.parse(raw.data) } as SseEvent
    } catch {
      /* ignore malformed event */
    }
  }
}
