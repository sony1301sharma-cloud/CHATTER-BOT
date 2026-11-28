import { create } from 'zustand'

/** A file that is being uploaded from this browser (not yet a server-side document). */
export interface UploadItem {
  id: string
  conversationId: string
  filename: string
  progress: number
  status: 'uploading' | 'failed'
  error?: string
}

interface UploadState {
  items: UploadItem[]
  add: (item: UploadItem) => void
  patch: (id: string, patch: Partial<UploadItem>) => void
  remove: (id: string) => void
  reset: () => void
}

export const useUploads = create<UploadState>((set) => ({
  items: [],
  add: (item) => set((s) => ({ items: [...s.items, item] })),
  patch: (id, patch) =>
    set((s) => ({ items: s.items.map((i) => (i.id === id ? { ...i, ...patch } : i)) })),
  remove: (id) => set((s) => ({ items: s.items.filter((i) => i.id !== id) })),
  reset: () => set({ items: [] }),
}))
