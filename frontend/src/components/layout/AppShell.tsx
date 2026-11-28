import { useEffect, useState } from 'react'
import { Outlet, useLocation, useNavigate } from 'react-router-dom'
import { PanelLeftOpen } from 'lucide-react'
import { Sidebar } from './Sidebar'
import { IconButton } from '@/components/ui/IconButton'
import { useIsDesktop } from '@/hooks/useIsDesktop'
import { NEW_CHAT_KEY, useChatStore } from '@/stores/chat'
import { isStreaming } from '@/hooks/useSendMessage'

export function AppShell() {
  const desktop = useIsDesktop()
  // Desktop: persistent sidebar (collapsible). Mobile: drawer, closed whenever the route changes.
  const [desktopOpen, setDesktopOpen] = useState(true)
  const [drawerPath, setDrawerPath] = useState<string | null>(null)
  const location = useLocation()
  const navigate = useNavigate()
  const open = desktop ? desktopOpen : drawerPath === location.pathname
  const setOpen = (v: boolean) =>
    desktop ? setDesktopOpen(v) : setDrawerPath(v ? location.pathname : null)

  // Ctrl/Cmd+K => new chat
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        if (!isStreaming(NEW_CHAT_KEY)) useChatStore.getState().clear(NEW_CHAT_KEY)
        navigate('/')
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [navigate])

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-bg">
      <Sidebar open={open} desktop={desktop} onClose={() => setOpen(false)} />
      <main className="relative flex min-w-0 flex-1 flex-col" id="main">
        {!open && (
          <div className="absolute left-3 top-3 z-20">
            <IconButton aria-label="Open sidebar" onClick={() => setOpen(true)}>
              <PanelLeftOpen className="h-5 w-5" aria-hidden="true" />
            </IconButton>
          </div>
        )}
        <Outlet />
      </main>
    </div>
  )
}
