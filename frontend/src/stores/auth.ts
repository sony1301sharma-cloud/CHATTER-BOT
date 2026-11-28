import { create } from 'zustand'
import type { User } from '@/types/api'

export type AuthStatus = 'booting' | 'authed' | 'anon'

interface AuthState {
  /** Access token lives in memory only. */
  token: string | null
  user: User | null
  status: AuthStatus
  setSession: (token: string, user: User) => void
  clear: () => void
}

export const useAuth = create<AuthState>((set) => ({
  token: null,
  user: null,
  status: 'booting',
  setSession: (token, user) => set({ token, user, status: 'authed' }),
  clear: () => set({ token: null, user: null, status: 'anon' }),
}))
