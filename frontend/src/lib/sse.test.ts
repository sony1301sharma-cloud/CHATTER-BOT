import { describe, expect, it } from 'vitest'
import { http, HttpResponse } from 'msw'
import { server } from '@/test/server'
import { sseBody } from '@/test/handlers'
import { ApiError } from '@/lib/api'
import { parseSse, streamChat, type RawSseEvent } from './sse'

function streamOf(chunks: string[]): ReadableStream<Uint8Array> {
  const enc = new TextEncoder()
  return new ReadableStream({
    start(c) {
      for (const ch of chunks) c.enqueue(enc.encode(ch))
      c.close()
    },
  })
}

async function collect<T>(gen: AsyncGenerator<T>): Promise<T[]> {
  const out: T[] = []
  for await (const v of gen) out.push(v)
  return out
}

describe('parseSse', () => {
  it('parses simple events', async () => {
    const evs = await collect(parseSse(streamOf(['event: token\ndata: {"delta":"hi"}\n\n'])))
    expect(evs).toEqual<RawSseEvent[]>([{ event: 'token', data: '{"delta":"hi"}' }])
  })

  it('joins multi-line data with newlines', async () => {
    const evs = await collect(parseSse(streamOf(['event: x\ndata: line1\ndata: line2\n\n'])))
    expect(evs[0]?.data).toBe('line1\nline2')
  })

  it('handles events split across chunks, even mid-line and mid-separator', async () => {
    const evs = await collect(
      parseSse(streamOf(['event: tok', 'en\nda', 'ta: {"a":1}\n', '\nevent: done\ndata: {}\n\n'])),
    )
    expect(evs.map((e) => e.event)).toEqual(['token', 'done'])
    expect(evs[0]?.data).toBe('{"a":1}')
  })

  it('handles CRLF line endings', async () => {
    const evs = await collect(parseSse(streamOf(['event: a\r\ndata: 1\r\n\r\n'])))
    expect(evs).toEqual([{ event: 'a', data: '1' }])
  })

  it('ignores comment pings', async () => {
    const evs = await collect(parseSse(streamOf([': ping\n\nevent: a\ndata: 1\n\n: ping\n\n'])))
    expect(evs).toEqual([{ event: 'a', data: '1' }])
  })
})

describe('streamChat', () => {
  it('yields typed events', async () => {
    server.use(
      http.post('/api/chat/stream', () =>
        HttpResponse.text(
          sseBody([
            {
              event: 'meta',
              data: { conversation_id: 'c1', user_message_id: 'u', assistant_message_id: 'a' },
            },
            { event: 'token', data: { delta: 'Hello' } },
          ]),
          { headers: { 'Content-Type': 'text/event-stream' } },
        ),
      ),
    )
    const evs = await collect(streamChat({ content: 'hi' }))
    expect(evs.map((e) => e.event)).toEqual(['meta', 'token'])
  })

  it('throws ApiError for a non-2xx JSON error', async () => {
    server.use(
      http.post('/api/chat/stream', () =>
        HttpResponse.json(
          {
            error: {
              code: 'validation_error',
              message: 'Bad content',
              fields: { content: 'too long' },
            },
          },
          { status: 422 },
        ),
      ),
    )
    const err = await collect(streamChat({ content: 'x' })).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect(err).toMatchObject({
      status: 422,
      code: 'validation_error',
      fields: { content: 'too long' },
    })
  })
})
