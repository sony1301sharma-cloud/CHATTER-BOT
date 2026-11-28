import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { http, HttpResponse } from 'msw'
import { toast } from 'sonner'
import { server } from '@/test/server'
import { authResponse } from '@/test/handlers'
import { useAuth } from '@/stores/auth'
import { AppRoutes } from '@/router'
import { MAX_UPLOAD_BYTES, validateFile } from '@/lib/upload'

vi.mock('sonner', async (orig) => {
  const mod = await orig<typeof import('sonner')>()
  return { ...mod, toast: Object.assign(vi.fn(), mod.toast, { error: vi.fn() }) }
})

describe('validateFile', () => {
  it('accepts supported extensions case-insensitively', () => {
    for (const name of ['a.pdf', 'B.DOCX', 'c.txt', 'd.md']) {
      expect(validateFile({ name, size: 10 })).toBeNull()
    }
  })
  it('rejects unsupported extensions and files without one', () => {
    expect(validateFile({ name: 'run.exe', size: 10 })).toMatch(/not supported/)
    expect(validateFile({ name: 'README', size: 10 })).toMatch(/not supported/)
  })
  it('rejects files over 20 MB', () => {
    expect(validateFile({ name: 'big.pdf', size: MAX_UPLOAD_BYTES + 1 })).toMatch(/20 MB/)
    expect(validateFile({ name: 'ok.pdf', size: MAX_UPLOAD_BYTES })).toBeNull()
  })
})

describe('attachments', () => {
  it('rejects unsupported files client-side with a toast and never calls the API', async () => {
    useAuth.getState().setSession(authResponse.access_token, authResponse.user)
    let posted = 0
    server.use(
      http.post('/api/documents', () => {
        posted++
        return HttpResponse.json({}, { status: 202 })
      }),
      http.post('/api/conversations', () => {
        posted++
        return HttpResponse.json({ id: 'x', title: '', updated_at: '' }, { status: 201 })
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
    await screen.findByRole('textbox', { name: 'Message' })
    const bad = new File(['x'], 'virus.exe', { type: 'application/octet-stream' })
    await userEvent.setup({ applyAccept: false }).upload(screen.getByTestId('file-input'), bad)
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('virus.exe'))
    expect(posted).toBe(0)
  })
})
