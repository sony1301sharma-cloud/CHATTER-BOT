import { useEffect, useState } from 'react'
import { BrowserRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Toaster } from 'sonner'
import { AppRoutes } from '@/router'
import { refreshAccessToken } from '@/lib/api'
import { useAuth } from '@/stores/auth'

function makeClient(): QueryClient {
  return new QueryClient({
    defaultOptions: { queries: { staleTime: 30_000, refetchOnWindowFocus: false, retry: 1 } },
  })
}

/** On load: try the refresh cookie. Success => authed, failure => anon (login page). */
function useBootAuth(): void {
  useEffect(() => {
    if (useAuth.getState().status !== 'booting') return
    void refreshAccessToken().then((token) => {
      if (!token) useAuth.getState().clear()
    })
  }, [])
}

export default function App() {
  const [client] = useState(makeClient)
  useBootAuth()
  return (
    <QueryClientProvider client={client}>
      <BrowserRouter>
        <AppRoutes />
      </BrowserRouter>
      <Toaster position="top-center" />
    </QueryClientProvider>
  )
}
