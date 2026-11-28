import { ApiError, failAuth, refreshAccessToken } from '@/lib/api'
import { useAuth } from '@/stores/auth'
import type { Document } from '@/types/api'

export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024
export const ALLOWED_EXTENSIONS = ['.pdf', '.docx', '.txt', '.md'] as const
export const ACCEPT_ATTR = ALLOWED_EXTENSIONS.join(',')

/** Returns an error message when the file must not be uploaded, otherwise null. */
export function validateFile(file: Pick<File, 'name' | 'size'>): string | null {
  const dot = file.name.lastIndexOf('.')
  const ext = dot >= 0 ? file.name.slice(dot).toLowerCase() : ''
  if (!(ALLOWED_EXTENSIONS as readonly string[]).includes(ext)) {
    return `"${file.name}" is not supported. Use PDF, DOCX, TXT or MD files.`
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return `"${file.name}" is larger than 20 MB.`
  }
  return null
}

interface XhrResult {
  status: number
  body: string
}

function sendOnce(
  form: FormData,
  token: string | null,
  onProgress: (pct: number) => void,
  signal?: AbortSignal,
): Promise<XhrResult> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', '/api/documents')
    xhr.withCredentials = true
    xhr.setRequestHeader('Accept', 'application/json')
    if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`)
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100))
    }
    xhr.onload = () => resolve({ status: xhr.status, body: xhr.responseText })
    xhr.onerror = () => reject(new ApiError(0, 'network_error', 'Network error while uploading.'))
    xhr.onabort = () => reject(new DOMException('Upload cancelled', 'AbortError'))
    signal?.addEventListener('abort', () => xhr.abort(), { once: true })
    xhr.send(form)
  })
}

function toError(r: XhrResult): ApiError {
  try {
    const b = JSON.parse(r.body) as { error?: { code?: string; message?: string } }
    return new ApiError(
      r.status,
      b.error?.code ?? 'upload_failed',
      b.error?.message ?? 'Upload failed.',
    )
  } catch {
    return new ApiError(r.status, 'upload_failed', 'Upload failed.')
  }
}

/** Upload with progress. A 401 refreshes the session once (shared with api.ts) and retries. */
export async function uploadDocument(
  file: File,
  conversationId: string | undefined,
  onProgress: (pct: number) => void,
  signal?: AbortSignal,
): Promise<Document> {
  const build = () => {
    const form = new FormData()
    form.append('file', file)
    if (conversationId) form.append('conversation_id', conversationId)
    return form
  }
  let res = await sendOnce(build(), useAuth.getState().token, onProgress, signal)
  if (res.status === 401) {
    const token = await refreshAccessToken()
    if (token) res = await sendOnce(build(), token, onProgress, signal)
    if (!token || res.status === 401) {
      failAuth()
      throw new ApiError(401, 'unauthorized', 'Your session has expired. Please sign in again.')
    }
  }
  if (res.status < 200 || res.status >= 300) throw toError(res)
  return JSON.parse(res.body) as Document
}
