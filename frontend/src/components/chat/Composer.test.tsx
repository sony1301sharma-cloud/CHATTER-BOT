import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Composer } from './Composer'

function setup(props: Partial<React.ComponentProps<typeof Composer>> = {}) {
  const onSend = vi.fn()
  const onStop = vi.fn()
  render(<Composer onSend={onSend} onStop={onStop} {...props} />)
  return { onSend, onStop, box: screen.getByRole('textbox', { name: 'Message' }) }
}

describe('Composer', () => {
  it('sends on Enter and clears the input', async () => {
    const user = userEvent.setup()
    const { onSend, box } = setup()
    await user.type(box, 'hello{Enter}')
    expect(onSend).toHaveBeenCalledWith('hello')
    expect(box).toHaveValue('')
  })

  it('Shift+Enter adds a newline instead of sending', async () => {
    const user = userEvent.setup()
    const { onSend, box } = setup()
    await user.type(box, 'a{Shift>}{Enter}{/Shift}b')
    expect(onSend).not.toHaveBeenCalled()
    expect(box).toHaveValue('a\nb')
  })

  it('disables send when the input is empty or whitespace', async () => {
    const user = userEvent.setup()
    const { box } = setup()
    const send = screen.getByRole('button', { name: 'Send message' })
    expect(send).toBeDisabled()
    await user.type(box, '   ')
    expect(send).toBeDisabled()
    await user.type(box, 'x')
    expect(send).toBeEnabled()
  })

  it('shows a stop button while streaming and calls onStop', async () => {
    const user = userEvent.setup()
    const { onStop } = setup({ streaming: true })
    expect(screen.queryByRole('button', { name: 'Send message' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Stop generating' }))
    expect(onStop).toHaveBeenCalledOnce()
  })
})
