import { useAuth } from '@/stores/auth'
import type { AuthResponse } from '@/types/api'

export class ApiError extends Error {
  readonly code: string
  readonly status: number
  readonly fields?: Record<string, string>

  constructor(status: number, code: string, message: string, fields?: Record<string, string>) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.fields = fields
  }
}

function normaliseFields(raw: unknown): Record<string, string> | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    out[k] = Array.isArray(v) ? v.map(String).join(', ') : String(v)
  }
  return out
}

export async function toApiError(res: Response): Promise<ApiError> {
  try {
    const body = (await res.json()) as {
      error?: { code?: string; message?: string; fields?: unknown }
    }
    const e = body.error
    return new ApiError(
      res.status,
      e?.code ?? 'http_error',
      e?.message ?? (res.statusText || 'Request failed'),
      normaliseFields(e?.fields),
    )
  } catch {
    return new ApiError(res.status, 'http_error', res.statusText || 'Request failed')
  }
}

// ---- auth failure handling (injectable for tests) ----
let onAuthFailure: () => void = () => {
  if (window.location.pathname.startsWith('/login')) return
  const here = window.location.pathname + window.location.search
  window.location.assign(`/login?next=${encodeURIComponent(here)}`)
}
/** Clear the session and send the user to /login (used by non-fetch transports such as uploads). */
export function failAuth(): void {
  useAuth.getState().clear()
  onAuthFailure()
}
export function setAuthFailureHandler(fn: () => void): void {
  onAuthFailure = fn
}

// ---- refresh (single shared in-flight promise) ----
let refreshing: Promise<string | null> | null = null

async function postRefresh(): Promise<AuthResponse> {
  const res = await fetch('/api/auth/refresh', { method: 'POST', credentials: 'include' })
  if (!res.ok) throw await toApiError(res)
  return (await res.json()) as AuthResponse
}

export function refreshAccessToken(): Promise<string | null> {
  refreshing ??= postRefresh()
    .then((r) => {
      useAuth.getState().setSession(r.access_token, r.user)
      return r.access_token
    })
    .catch(() => null)
    .finally(() => {
      refreshing = null
    })
  return refreshing
}

const NO_REFRESH = ['/api/auth/login', '/api/auth/register', '/api/auth/refresh']

/**
 * fetch with credentials + bearer header. On a 401 refreshes once (shared promise)
 * and retries once; on a second failure clears auth and triggers the login redirect.
 */
export async function authFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const send = (token: string | null) => {
    const headers = new Headers(init.headers)
    if (token) headers.set('Authorization', `Bearer ${token}`)
    return fetch(path, { ...init, headers, credentials: 'include' })
  }
  const res = await send(useAuth.getState().token)
  if (res.status !== 401 || NO_REFRESH.includes(path)) return res

  const token = await refreshAccessToken()
  if (token) {
    const retry = await send(token)
    if (retry.status !== 401) return retry
  }
  useAuth.getState().clear()
  onAuthFailure()
  throw new ApiError(401, 'unauthorized', 'Your session has expired. Please sign in again.')
}

interface RequestOptions {
  method?: string
  body?: unknown
  signal?: AbortSignal
}

export async function request<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json'
  const res = await authFetch(path, {
    method: opts.method ?? 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    signal: opts.signal,
  })
  if (!res.ok) throw await toApiError(res)
  if (res.status === 204) return undefined as T
  return (await res.json()) as T
}

export const api = {
  get: <T>(path: string, signal?: AbortSignal) => request<T>(path, { signal }),
  post: <T>(path: string, body?: unknown) => request<T>(path, { method: 'POST', body }),
  patch: <T>(path: string, body?: unknown) => request<T>(path, { method: 'PATCH', body }),
  delete: <T = void>(path: string) => request<T>(path, { method: 'DELETE' }),
}

export async function authRequest(
  kind: 'login' | 'register',
  body: Record<string, string>,
): Promise<AuthResponse> {
  const res = await fetch(`/api/auth/${kind}`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body),
  })
  if (!res.ok) throw await toApiError(res)
  const data = (await res.json()) as AuthResponse
  useAuth.getState().setSession(data.access_token, data.user)
  return data
}

export async function logoutRequest(): Promise<void> {
  try {
    await fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'include',
      headers: { Authorization: `Bearer ${useAuth.getState().token ?? ''}` },
    })
  } catch {
    /* ignore network errors; we clear locally regardless */
  }
}
