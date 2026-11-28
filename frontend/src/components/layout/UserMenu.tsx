import { useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { LogOut } from 'lucide-react'
import { Menu } from '@/components/ui/Menu'
import { logoutRequest } from '@/lib/api'
import { useAuth } from '@/stores/auth'
import { useChatStore } from '@/stores/chat'

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  const letters = parts.length > 1 ? [parts[0]?.[0], parts[parts.length - 1]?.[0]] : [parts[0]?.[0]]
  return letters.filter(Boolean).join('').toUpperCase() || '?'
}

export function UserMenu() {
  const user = useAuth((s) => s.user)
  const navigate = useNavigate()
  const qc = useQueryClient()

  const logout = async () => {
    await logoutRequest()
    qc.clear()
    useChatStore.getState().reset()
    useAuth.getState().clear()
    navigate('/login', { replace: true })
  }

  const name = user?.display_name ?? 'Account'
  return (
    <Menu
      label="User menu"
      side="top"
      align="start"
      className="w-full"
      items={[
        {
          label: 'Log out',
          icon: <LogOut className="h-4 w-4" aria-hidden="true" />,
          onSelect: logout,
        },
      ]}
      trigger={(p) => (
        <button
          {...p}
          type="button"
          aria-label={`User menu for ${name}`}
          className="flex w-full items-center gap-2.5 rounded-xl p-1.5 text-left transition-colors duration-150 hover:bg-hover"
        >
          <span
            aria-hidden="true"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-active text-xs font-semibold text-primary"
          >
            {initials(name)}
          </span>
          <span className="truncate text-sm text-text">{name}</span>
        </button>
      )}
    />
  )
}
