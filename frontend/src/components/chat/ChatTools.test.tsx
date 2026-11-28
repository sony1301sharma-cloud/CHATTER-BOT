import { describe, expect, it } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { http, HttpResponse } from 'msw'
import { server } from '@/test/server'
import { authResponse, sseBody } from '@/test/handlers'
import { useAuth } from '@/stores/auth'
import { AppRoutes } from '@/router'

const cite = (n: number, page: number) => ({
  n,
  type: 'document',
  document_id: 'd1',
  chunk_id: `k${n}`,
  filename: 'dbms.pdf',
  page,
  snippet: `snippet ${n}`,
  title: null,
  url: null,
  source: null,
  published_at: null,
})

describe('chat flow with tools and citations', () => {
  it('shows a tool chip that completes, streams tokens, renders citation chips and the title', async () => {
    useAuth.getState().setSession(authResponse.access_token, authResponse.user)
    const enc = new TextEncoder()
    const h: { ctrl: ReadableStreamDefaultController<Uint8Array> | null } = { ctrl: null }
    const push = (events: { event: string; data: unknown }[]) =>
      h.ctrl?.enqueue(enc.encode(sseBody(events)))
    let listed = false
    server.use(
      http.get('/api/conversations', () =>
        HttpResponse.json({
          items: listed
            ? [{ id: 'c9', title: 'Notes summary', updated_at: '2025-01-01T00:00:00Z' }]
            : [],
          next_cursor: null,
        }),
      ),
      http.get('/api/conversations/c9', () =>
        HttpResponse.json({ error: { code: 'not_found', message: 'nf' } }, { status: 404 }),
      ),
      http.post('/api/chat/stream', () => {
        const stream = new ReadableStream<Uint8Array>({
          start(c) {
            h.ctrl = c
          },
        })
        return new HttpResponse(stream, { headers: { 'Content-Type': 'text/event-stream' } })
      }),
    )
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/']}>
          <AppRoutes />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    const user = userEvent.setup()
    await user.type(await screen.findByRole('textbox', { name: 'Message' }), 'summarize{Enter}')
    await waitFor(() => expect(h.ctrl).not.toBeNull())

    push([
      {
        event: 'meta',
        data: { conversation_id: 'c9', user_message_id: 'u9', assistant_message_id: 'a9' },
      },
      { event: 'tool_start', data: { id: 't1', name: 'search_documents', input: { query: 'x' } } },
    ])
    const running = await screen.findByText('Searching your documents…')
    expect(running.closest('li')).toHaveAttribute('data-status', 'running')

    push([
      {
        event: 'tool_end',
        data: { id: 't1', name: 'search_documents', summary: '5 passages', source_count: 5 },
      },
      { event: 'token', data: { delta: 'It covers ACID [1] and ' } },
      { event: 'token', data: { delta: 'normal forms [2].' } },
    ])
    const done = await screen.findByText('Found 5 passages')
    expect(done.closest('li')).toHaveAttribute('data-status', 'done')
    expect(screen.queryByText('Searching your documents…')).not.toBeInTheDocument()
    expect(await screen.findByText(/It covers ACID/)).toBeInTheDocument()

    listed = true
    push([
      { event: 'citations', data: { items: [cite(1, 3), cite(2, 7)] } },
      { event: 'title', data: { conversation_id: 'c9', title: 'Notes summary' } },
      {
        event: 'done',
        data: {
          assistant_message_id: 'a9',
          final_content: 'It covers ACID [1] and normal forms [2].',
          model: 'm',
          latency_ms: 1,
          input_tokens: 1,
          output_tokens: 1,
          status: 'complete',
        },
      },
    ])
    h.ctrl?.close()

    expect(
      await screen.findByRole('button', { name: /Citation 1: dbms\.pdf, page 3/ }),
    ).toBeVisible()
    expect(screen.getByRole('button', { name: /Citation 2: dbms\.pdf, page 7/ })).toBeVisible()
    expect(screen.getByRole('button', { name: /Sources \(2\)/ })).toBeInTheDocument()
    await waitFor(() =>
      expect(screen.getAllByRole('link', { name: 'Notes summary' }).length).toBeGreaterThan(0),
    )
  })
})
