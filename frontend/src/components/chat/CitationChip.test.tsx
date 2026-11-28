import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { CitationChip } from './CitationChip'
import { AssistantMessage } from './AssistantMessage'
import type { ChatMessage } from '@/stores/chat'
import type { Citation } from '@/types/api'

const doc: Citation = {
  n: 1,
  type: 'document',
  document_id: 'd1',
  chunk_id: 'k1',
  filename: 'dbms_notes.pdf',
  page: 7,
  snippet: 'Normalisation reduces redundancy.',
  title: null,
  url: null,
  source: null,
  published_at: null,
}
const web: Citation = {
  n: 2,
  type: 'web',
  document_id: null,
  chunk_id: null,
  filename: null,
  page: null,
  snippet: '',
  title: 'ISRO launches satellite',
  url: 'https://example.com/isro',
  source: 'The Hindu',
  published_at: '2025-03-01T00:00:00Z',
}

describe('CitationChip', () => {
  it('shows the popover on hover and on keyboard focus, and Esc hides it', async () => {
    const user = userEvent.setup()
    render(<CitationChip citation={doc} onOpenSource={() => undefined} />)
    const chip = screen.getByRole('button', { name: /Citation 1/ })
    await user.hover(chip)
    const tip = await screen.findByRole('tooltip')
    expect(tip).toHaveTextContent('dbms_notes.pdf')
    expect(tip).toHaveTextContent('Page 7')
    expect(tip).toHaveTextContent('Normalisation reduces redundancy.')
    await user.unhover(chip)
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()

    await user.tab()
    expect(chip).toHaveFocus()
    expect(await screen.findByRole('tooltip')).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
  })

  it('opens the source panel for document citations', async () => {
    const onOpen = vi.fn()
    render(<CitationChip citation={doc} onOpenSource={onOpen} />)
    await userEvent.click(screen.getByRole('button', { name: /Citation 1/ }))
    expect(onOpen).toHaveBeenCalledWith(doc)
  })

  it('links web citations to a new tab safely', async () => {
    const onOpen = vi.fn()
    render(<CitationChip citation={web} onOpenSource={onOpen} />)
    const link = screen.getByRole('link', { name: /Citation 2/ })
    expect(link).toHaveAttribute('href', 'https://example.com/isro')
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
    await userEvent.hover(link)
    const tip = await screen.findByRole('tooltip')
    expect(tip).toHaveTextContent('The Hindu')
    expect(tip).toHaveTextContent('ISRO launches satellite')
    expect(onOpen).not.toHaveBeenCalled()
  })

  it('renders a marker with no matching citation as plain text', () => {
    const message: ChatMessage = {
      id: 'a',
      role: 'assistant',
      content: 'Known [1] and unknown [9].',
      status: 'complete',
      citations: [doc],
      tools: [],
      feedback: null,
    }
    render(
      <AssistantMessage
        message={message}
        isLast
        onFeedback={() => undefined}
        onRegenerate={() => undefined}
        onRetry={() => undefined}
        onOpenSource={() => undefined}
      />,
    )
    expect(screen.getByRole('button', { name: /Citation 1/ })).toBeInTheDocument()
    expect(screen.getByText(/unknown \[9\]\./)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Citation 9/ })).not.toBeInTheDocument()
  })
})
