import { http, HttpResponse } from 'msw'
import type { AuthResponse, User } from '@/types/api'

export const testUser: User = {
  id: 'u1',
  email: 'ada@example.com',
  display_name: 'Ada Lovelace',
  created_at: '2025-01-01T00:00:00Z',
}

export const authResponse: AuthResponse = { access_token: 'tok-1', user: testUser }

export function sseBody(events: { event: string; data: unknown }[]): string {
  return events.map((e) => `event: ${e.event}\ndata: ${JSON.stringify(e.data)}\n\n`).join('')
}

/** Default handlers; tests override with server.use(...). */
export const handlers = [
  http.post('/api/auth/refresh', () => HttpResponse.json(authResponse)),
  http.post('/api/auth/logout', () => new HttpResponse(null, { status: 204 })),
  http.get('/api/health', () =>
    HttpResponse.json({ status: 'ok', db: 'ok', version: '1', model: 'test-model' }),
  ),
  http.get('/api/conversations', () => HttpResponse.json({ items: [], next_cursor: null })),
]
