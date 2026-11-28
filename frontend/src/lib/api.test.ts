import { beforeEach, describe, expect, it, vi } from 'vitest'
import { http, HttpResponse } from 'msw'
import { server } from '@/test/server'
import { api, setAuthFailureHandler } from './api'
import { useAuth } from '@/stores/auth'
import { authResponse } from '@/test/handlers'

describe('api refresh logic', () => {
  beforeEach(() => {
    useAuth.setState({ token: 'stale', user: authResponse.user, status: 'authed' })
  })

  it('shares one refresh between concurrent 401s, then retries both', async () => {
    let refreshes = 0
    server.use(
      http.post('/api/auth/refresh', async () => {
        refreshes++
        await new Promise((r) => setTimeout(r, 20))
        return HttpResponse.json(authResponse)
      }),
      http.get('/api/thing/:id', ({ request, params }) => {
        const ok = request.headers.get('Authorization') === 'Bearer tok-1'
        return ok
          ? HttpResponse.json({ id: params.id })
          : HttpResponse.json({ error: { code: 'unauthorized', message: 'no' } }, { status: 401 })
      }),
    )
    const [a, b] = await Promise.all([
      api.get<{ id: string }>('/api/thing/1'),
      api.get<{ id: string }>('/api/thing/2'),
    ])
    expect(a.id).toBe('1')
    expect(b.id).toBe('2')
    expect(refreshes).toBe(1)
    expect(useAuth.getState().token).toBe('tok-1')
  })

  it('clears auth and redirects to login when refresh fails', async () => {
    const onFail = vi.fn()
    setAuthFailureHandler(onFail)
    server.use(
      http.post('/api/auth/refresh', () =>
        HttpResponse.json({ error: { code: 'unauthorized', message: 'expired' } }, { status: 401 }),
      ),
      http.get('/api/thing', () =>
        HttpResponse.json({ error: { code: 'unauthorized', message: 'no' } }, { status: 401 }),
      ),
    )
    await expect(api.get('/api/thing')).rejects.toMatchObject({ status: 401 })
    expect(onFail).toHaveBeenCalledOnce()
    expect(useAuth.getState().status).toBe('anon')
    expect(useAuth.getState().token).toBeNull()
  })

  it('does not retry more than once if the retried request is still 401', async () => {
    const onFail = vi.fn()
    setAuthFailureHandler(onFail)
    let calls = 0
    server.use(
      http.get('/api/thing', () => {
        calls++
        return HttpResponse.json(
          { error: { code: 'unauthorized', message: 'no' } },
          { status: 401 },
        )
      }),
    )
    await expect(api.get('/api/thing')).rejects.toMatchObject({ status: 401 })
    expect(calls).toBe(2)
    expect(onFail).toHaveBeenCalledOnce()
  })
})
