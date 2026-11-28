import '@testing-library/jest-dom/vitest'
import { afterAll, afterEach, beforeAll } from 'vitest'
import { cleanup } from '@testing-library/react'
import { server } from './server'
import { useAuth } from '@/stores/auth'
import { useChatStore } from '@/stores/chat'

beforeAll(() => server.listen())
afterEach(() => {
  cleanup()
  server.resetHandlers()
  useAuth.setState({ token: null, user: null, status: 'booting' })
  useChatStore.getState().reset()
})
afterAll(() => server.close())

// jsdom gaps
if (!Element.prototype.scrollTo) {
  Element.prototype.scrollTo = () => undefined
}
