import { useEffect, useState } from 'react'

const QUERY = '(min-width: 1024px)'

function read(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia(QUERY).matches
    : true
}

/** True at >= 1024px (Tailwind `lg`). */
export function useIsDesktop(): boolean {
  const [desktop, setDesktop] = useState(read)
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia(QUERY)
    const on = () => setDesktop(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return desktop
}
