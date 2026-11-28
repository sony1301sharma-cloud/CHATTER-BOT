import { useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { PanelLeftClose, Plus } from 'lucide-react'
import { ConversationList } from './ConversationList'
import { UserMenu } from './UserMenu'
import { IconButton } from '@/components/ui/IconButton'
import { useHealth } from '@/hooks/queries'
import { isStreaming } from '@/hooks/useSendMessage'
import { cn } from '@/lib/cn'
import { NEW_CHAT_KEY, useChatStore } from '@/stores/chat'

interface Props {
  open: boolean
  desktop: boolean
  onClose: () => void
}

export function Sidebar({ open, desktop, onClose }: Props) {
  const navigate = useNavigate()
  const health = useHealth()
  const model = health.data?.model

  // Mobile drawer behaves like a modal: focus moves in, Tab is trapped, Esc closes, focus returns.
  const navRef = useRef<HTMLElement | null>(null)
  const modal = !desktop && open
  const closeRef = useRef(onClose)
  useEffect(() => {
    closeRef.current = onClose
  })
  useEffect(() => {
    if (!modal) return
    const previous = document.activeElement as HTMLElement | null
    const focusables = () =>
      Array.from(
        navRef.current?.querySelectorAll<HTMLElement>(
          'a[href],button:not([disabled]),[tabindex]:not([tabindex="-1"])',
        ) ?? [],
      )
    focusables()[0]?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeRef.current()
      } else if (e.key === 'Tab') {
        const els = focusables()
        const first = els[0]
        const last = els[els.length - 1]
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault()
          last?.focus()
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault()
          first?.focus()
        }
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      if (previous && document.contains(previous)) previous.focus()
    }
  }, [modal])

  const newChat = () => {
    if (!isStreaming(NEW_CHAT_KEY)) useChatStore.getState().clear(NEW_CHAT_KEY)
    navigate('/')
  }

  return (
    <>
      {!desktop && open && (
        <div
          className="fixed inset-0 z-30 animate-fade-in bg-text/30"
          onClick={onClose}
          aria-hidden="true"
          data-testid="sidebar-backdrop"
        />
      )}
      <nav
        ref={navRef}
        aria-label="Conversations"
        aria-hidden={!open}
        className={cn(
          'z-40 flex h-dvh w-[260px] shrink-0 flex-col border-r border-border bg-sidebar p-3 transition-[transform,margin,visibility] duration-200 ease-out',
          desktop ? 'relative' : 'fixed inset-y-0 left-0',
          open
            ? 'visible translate-x-0'
            : cn('invisible', desktop ? '-ml-[260px]' : '-translate-x-full'),
        )}
      >
        <div className="mb-2 flex items-center justify-between">
          <span className="px-2 text-lg font-semibold text-primary">Chatter</span>
          <IconButton aria-label="Close sidebar" onClick={onClose}>
            <PanelLeftClose className="h-5 w-5" aria-hidden="true" />
          </IconButton>
        </div>

        <button
          type="button"
          onClick={newChat}
          className="flex h-11 w-full items-center gap-2 rounded-xl bg-surface px-3 text-text shadow-soft transition-colors duration-150 ease-out hover:bg-hover"
        >
          <Plus className="h-5 w-5 text-primary" aria-hidden="true" />
          New chat
        </button>

        <div className="scroll-thin -mx-1 mt-2 min-h-0 flex-1 overflow-y-auto px-1">
          <ConversationList />
        </div>

        <div className="mt-2 border-t border-border pt-3">
          <p className="mb-2 truncate px-1 text-xs text-muted">
            {model ? `${model} • ` : ''}Google News RSS
          </p>
          <UserMenu />
        </div>
      </nav>
    </>
  )
}
