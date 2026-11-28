import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { Spinner } from '@/components/ui/Spinner'
import { useAuth } from '@/stores/auth'

export function FullScreenSpinner() {
  return (
    <div className="flex h-dvh w-full items-center justify-center bg-bg">
      <Spinner className="h-8 w-8" label="Loading Chatter" />
    </div>
  )
}

export function RequireAuth() {
  const status = useAuth((s) => s.status)
  const location = useLocation()
  if (status === 'booting') return <FullScreenSpinner />
  if (status === 'anon') {
    const next = encodeURIComponent(location.pathname + location.search)
    return <Navigate to={`/login?next=${next}`} replace />
  }
  return <Outlet />
}
