import { describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { http, HttpResponse } from 'msw'
import { server } from '@/test/server'
import { authResponse } from '@/test/handlers'
import { useAuth } from '@/stores/auth'
import { ConversationList } from './ConversationList'

function renderList() {
  useAuth.getState().setSession(authResponse.access_token, authResponse.user)
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/']}>
        <div className="overflow-y-auto" data-testid="scroll-container">
          <ConversationList />
        </div>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('ConversationList menu', () => {
  it('renders menu via portal outside overflow container, closes on outside click, and supports rename & delete', async () => {
    let deletedId: string | null = null
    let renamedTitle: string | null = null
    const now = new Date().toISOString()

    server.use(
      http.get('/api/conversations', () =>
        HttpResponse.json({
          items: [
            { id: 'c1', title: 'Simple Concept Explanation', updated_at: now },
            { id: 'c2', title: 'Explaining Quantum Numbers', updated_at: now },
          ],
          next_cursor: null,
        }),
      ),
      http.patch('/api/conversations/c1', async ({ request }) => {
        const body = (await request.json()) as { title: string }
        renamedTitle = body.title
        return HttpResponse.json({ id: 'c1', title: body.title, updated_at: now })
      }),
      http.delete('/api/conversations/c1', () => {
        deletedId = 'c1'
        return new HttpResponse(null, { status: 204 })
      }),
    )

    renderList()
    const user = userEvent.setup()

    const trigger = await screen.findByRole('button', {
      name: 'Actions for Simple Concept Explanation',
    })
    await user.click(trigger)

    const menu = screen.getByRole('menu', { name: 'Actions for Simple Concept Explanation' })
    expect(menu).toBeInTheDocument()
    expect(menu).toHaveClass('fixed', 'z-50')
    expect(screen.getByTestId('scroll-container')).not.toContainElement(menu)
    expect(trigger.closest('li')).toHaveClass('z-20')

    // Clicking outside closes the menu
    await user.click(document.body)
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()

    // Re-open and test Rename
    await user.click(trigger)
    await user.click(screen.getByRole('menuitem', { name: 'Rename' }))
    const input = screen.getByRole('textbox', { name: 'Conversation title' })
    await user.clear(input)
    await user.type(input, 'Updated Title{Enter}')
    await waitFor(() => expect(renamedTitle).toBe('Updated Title'))

    // Re-open and test Delete
    await user.click(screen.getByRole('button', { name: 'Actions for Simple Concept Explanation' }))
    await user.click(screen.getByRole('menuitem', { name: 'Delete' }))
    expect(screen.getByRole('dialog', { name: 'Delete conversation?' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(deletedId).toBe('c1'))
  })

  it('positions beside trigger on wide screens and below trigger on narrow screens', async () => {
    const now = new Date().toISOString()
    server.use(
      http.get('/api/conversations', () =>
        HttpResponse.json({
          items: [{ id: 'c1', title: 'Chat One', updated_at: now }],
          next_cursor: null,
        }),
      ),
    )

    renderList()
    const user = userEvent.setup()
    const trigger = await screen.findByRole('button', { name: 'Actions for Chat One' })

    vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue({
      x: 220,
      y: 120,
      width: 32,
      height: 32,
      top: 120,
      right: 252,
      bottom: 152,
      left: 220,
      toJSON: () => ({}),
    })

    // Wide viewport: places to the right of the trigger (252 + 6 = 258)
    Object.defineProperty(window, 'innerWidth', { value: 1280, configurable: true })
    Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true })
    await user.click(trigger)
    let menu = screen.getByRole('menu', { name: 'Actions for Chat One' })
    expect(menu.style.left).toBe('258px')
    expect(menu.style.top).toBe('120px')

    // Close and simulate narrow viewport (320px): places below the trigger without overflowing
    await user.keyboard('{Escape}')
    Object.defineProperty(window, 'innerWidth', { value: 320, configurable: true })
    await user.click(trigger)
    menu = screen.getByRole('menu', { name: 'Actions for Chat One' })
    expect(menu.style.top).toBe('158px')
    expect(parseInt(menu.style.left, 10)).toBeGreaterThanOrEqual(8)
  })
})
