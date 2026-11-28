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

describe('chat flow', () => {
  it('streams a reply, replaces it with final_content, and updates the sidebar title', async () => {
    useAuth.getState().setSession(authResponse.access_token, authResponse.user)
    let listed = false
    server.use(
      http.get('/api/conversations', () =>
        HttpResponse.json({
          items: listed
            ? [{ id: 'c1', title: 'Greetings', updated_at: new Date().toISOString() }]
            : [],
          next_cursor: null,
        }),
      ),
      http.get('/api/conversations/c1', () =>
        HttpResponse.json({
          id: 'c1',
          title: 'Greetings',
          created_at: '',
          updated_at: '',
          documents: [],
          messages: [
            {
              id: 'um',
              role: 'user',
              content: 'hi',
              status: 'complete',
              citations: [],
              tool_calls: [],
              feedback: null,
              created_at: '',
            },
            {
              id: 'am',
              role: 'assistant',
              content: 'Hello **there**!',
              status: 'complete',
              citations: [],
              tool_calls: [],
              feedback: null,
              created_at: '',
            },
          ],
        }),
      ),
      http.post('/api/chat/stream', () => {
        listed = true
        return HttpResponse.text(
          sseBody([
            {
              event: 'meta',
              data: { conversation_id: 'c1', user_message_id: 'um', assistant_message_id: 'am' },
            },
            { event: 'token', data: { delta: 'Hello ' } },
            { event: 'token', data: { delta: '**there**!' } },
            { event: 'title', data: { conversation_id: 'c1', title: 'Greetings' } },
            {
              event: 'done',
              data: {
                assistant_message_id: 'am',
                final_content: 'Hello **there**!',
                model: 'm',
                latency_ms: 1,
                input_tokens: 1,
                output_tokens: 1,
                status: 'complete',
              },
            },
          ]),
          { headers: { 'Content-Type': 'text/event-stream' } },
        )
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
    await user.type(await screen.findByRole('textbox', { name: 'Message' }), 'hi{Enter}')

    // user bubble + rendered markdown (bold) for the assistant
    expect(await screen.findByText('there')).toBeInTheDocument()
    expect(screen.getByText('there').tagName).toBe('STRONG')
    // sidebar lists the new conversation with its title
    await waitFor(() =>
      expect(screen.getAllByRole('link', { name: 'Greetings' }).length).toBeGreaterThan(0),
    )
    await waitFor(() => expect(document.title).toBe('Greetings – Chatter'))
  })

  it('shows an error row with Retry when the stream fails', async () => {
    useAuth.getState().setSession(authResponse.access_token, authResponse.user)
    server.use(
      http.post('/api/chat/stream', () =>
        HttpResponse.text(
          sseBody([
            {
              event: 'meta',
              data: { conversation_id: 'c2', user_message_id: 'u', assistant_message_id: 'a' },
            },
            { event: 'error', data: { code: 'llm_error', message: 'Model unavailable' } },
          ]),
          { headers: { 'Content-Type': 'text/event-stream' } },
        ),
      ),
      http.get('/api/conversations/c2', () =>
        HttpResponse.json({ error: { code: 'not_found', message: 'nf' } }, { status: 404 }),
      ),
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
    await user.type(await screen.findByRole('textbox', { name: 'Message' }), 'hello{Enter}')
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeInTheDocument()
  })
})
