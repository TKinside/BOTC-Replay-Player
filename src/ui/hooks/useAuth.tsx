import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import type { AuthUser, SiteCapabilities } from '@/lib/accountContent'
import {
  AUTH_CHANGED_EVENT,
  EMPTY_CAPABILITIES,
  fetchCurrentUser,
  fetchSiteCapabilities,
  logoutAccount,
} from '../lib/authApi'

export interface AuthContextValue {
  loading: boolean
  capabilities: SiteCapabilities
  authAvailable: boolean
  user: AuthUser | null
  refresh: () => Promise<void>
  setUser: (next: AuthUser | null) => void
  logout: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue>({
  loading: false,
  capabilities: EMPTY_CAPABILITIES,
  authAvailable: false,
  user: null,
  refresh: async () => {},
  setUser: () => {},
  logout: async () => {},
})

/** Provides server capabilities and current user session state across the app. */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true)
  const [capabilities, setCapabilities] = useState<SiteCapabilities>(EMPTY_CAPABILITIES)
  const [user, setUser] = useState<AuthUser | null>(null)

  const refresh = useCallback(async (signal?: AbortSignal) => {
    const caps = await fetchSiteCapabilities(signal)
    if (signal?.aborted) return
    setCapabilities(caps)
    if (caps.available && caps.auth) {
      const current = await fetchCurrentUser(signal)
      if (signal?.aborted) return
      setUser(current)
    } else {
      setUser(null)
    }
    setLoading(false)
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    queueMicrotask(() => {
      if (!controller.signal.aborted) {
        void refresh(controller.signal)
      }
    })
    const onAuthChanged = () => {
      void refresh()
    }
    window.addEventListener(AUTH_CHANGED_EVENT, onAuthChanged)
    return () => {
      controller.abort()
      window.removeEventListener(AUTH_CHANGED_EVENT, onAuthChanged)
    }
  }, [refresh])

  const logout = useCallback(async () => {
    try {
      await logoutAccount()
    } catch {
      // Clear local session display regardless
    }
    setUser(null)
    window.dispatchEvent(new Event(AUTH_CHANGED_EVENT))
  }, [])

  const value = useMemo<AuthContextValue>(
    () => ({
      loading,
      capabilities,
      authAvailable: capabilities.available && capabilities.auth,
      user,
      refresh: () => refresh(),
      setUser,
      logout,
    }),
    [loading, capabilities, user, refresh, logout],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue {
  return useContext(AuthContext)
}
