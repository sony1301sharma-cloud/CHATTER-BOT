import { describe, expect, it } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { http, HttpResponse } from 'msw'
import { server } from '@/test/server'
import { useAuth } from '@/stores/auth'
import LoginPage from './LoginPage'
import RegisterPage from './RegisterPage'

function renderPage(ui: React.ReactElement) {
  useAuth.setState({ status: 'anon' })
  return render(<MemoryRouter>{ui}</MemoryRouter>)
}

describe('LoginPage', () => {
  it('shows zod validation messages', async () => {
    const user = userEvent.setup()
    renderPage(<LoginPage />)
    await user.type(screen.getByLabelText('Email'), 'not-an-email')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByText('Enter a valid email address')).toBeInTheDocument()
    expect(screen.getByText('Enter your password')).toBeInTheDocument()
  })

  it('shows "Incorrect email or password" for invalid_credentials', async () => {
    server.use(
      http.post('/api/auth/login', () =>
        HttpResponse.json(
          { error: { code: 'invalid_credentials', message: 'whatever the server says' } },
          { status: 401 },
        ),
      ),
    )
    const user = userEvent.setup()
    renderPage(<LoginPage />)
    await user.type(screen.getByLabelText('Email'), 'a@b.co')
    await user.type(screen.getByLabelText('Password'), 'secret123')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByText('Incorrect email or password')).toBeInTheDocument()
  })

  it('stores the session on success', async () => {
    server.use(
      http.post('/api/auth/login', () =>
        HttpResponse.json({
          access_token: 'abc',
          user: { id: '1', email: 'a@b.co', display_name: 'A', created_at: '' },
        }),
      ),
    )
    const user = userEvent.setup()
    renderPage(<LoginPage />)
    await user.type(screen.getByLabelText('Email'), 'a@b.co')
    await user.type(screen.getByLabelText('Password'), 'secret123')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    await waitFor(() => expect(useAuth.getState().token).toBe('abc'))
  })
})

describe('RegisterPage', () => {
  it('enforces password rules (min 8, letter and digit)', async () => {
    const user = userEvent.setup()
    renderPage(<RegisterPage />)
    await user.type(screen.getByLabelText('Name'), 'Ada')
    await user.type(screen.getByLabelText('Email'), 'a@b.co')
    await user.type(screen.getByLabelText('Password'), 'abcdefgh')
    await user.click(screen.getByRole('button', { name: 'Create account' }))
    expect(await screen.findByText('Password must include a digit')).toBeInTheDocument()
  })

  it('maps API field errors onto inputs', async () => {
    server.use(
      http.post('/api/auth/register', () =>
        HttpResponse.json(
          {
            error: {
              code: 'validation_error',
              message: 'Invalid',
              fields: { email: 'Email already registered' },
            },
          },
          { status: 422 },
        ),
      ),
    )
    const user = userEvent.setup()
    renderPage(<RegisterPage />)
    await user.type(screen.getByLabelText('Name'), 'Ada')
    await user.type(screen.getByLabelText('Email'), 'a@b.co')
    await user.type(screen.getByLabelText('Password'), 'abcdefg1')
    await user.click(screen.getByRole('button', { name: 'Create account' }))
    expect(await screen.findByText('Email already registered')).toBeInTheDocument()
  })
})
