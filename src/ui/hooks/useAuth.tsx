import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import type { AuthUser, SiteCapabilities } from '@/lib/accountContent'
import { isMaintenanceBlocking } from '@/lib/siteMaintenance'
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
  maintenanceBlocking: boolean
  user: AuthUser | null
  refresh: () => Promise<void>
  setUser: (next: AuthUser | null) => void
  logout: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue>({
  loading: false,
  capabilities: EMPTY_CAPABILITIES,
  authAvailable: false,
  maintenanceBlocking: false,
  user: null,
  refresh: async () => {},
  setUser: () => {},
  logout: async () => {},
})

const MAINTENANCE_POLL_INTERVAL_MS = 60_000

/** Provides server capabilities and current user session state across the app. */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true)
  const [capabilities, setCapabilities] = useState<SiteCapabilities>(EMPTY_CAPABILITIES)
  const [user, setUser] = useState<AuthUser | null>(null)
  const everAvailableRef = useRef(false)
  const capabilitiesRef = useRef<SiteCapabilities>(EMPTY_CAPABILITIES)

  const refresh = useCallback(async (signal?: AbortSignal) => {
    const caps = await fetchSiteCapabilities(signal)
    if (signal?.aborted) return
    if (caps.available) everAvailableRef.current = true
    capabilitiesRef.current = caps
    setCapabilities(caps)
    if (caps.available && caps.auth) {
      if (!isMaintenanceBlocking(caps.maintenance)) {
        const current = await fetchCurrentUser(signal)
        if (signal?.aborted) return
        setUser(current)
      }
      // When maintenance is blocking, preserve the currently displayed user session.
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

  useEffect(() => {
    const poll = async () => {
      if (!everAvailableRef.current) return
      const next = await fetchSiteCapabilities()
      const prev = capabilitiesRef.current
      const prevBlocking = isMaintenanceBlocking(prev.maintenance)
      const nextBlocking = isMaintenanceBlocking(next.maintenance)
      const prevStarted = prev.maintenance?.startedAt ?? null
      const nextStarted = next.maintenance?.startedAt ?? null
      if (
        prev.available !== next.available ||
        prevBlocking !== nextBlocking ||
        prevStarted !== nextStarted
      ) {
        await refresh()
        return
      }
      capabilitiesRef.current = next
      setCapabilities(next)
    }

    const timer = window.setInterval(() => {
      void poll()
    }, MAINTENANCE_POLL_INTERVAL_MS)
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void poll()
      }
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisibility)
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

  const maintenanceBlocking = isMaintenanceBlocking(capabilities.maintenance)

  const value = useMemo<AuthContextValue>(
    () => ({
      loading,
      capabilities,
      authAvailable: capabilities.available && capabilities.auth,
      maintenanceBlocking,
      user,
      refresh: () => refresh(),
      setUser,
      logout,
    }),
    [loading, capabilities, maintenanceBlocking, user, refresh, logout],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue {
  return useContext(AuthContext)
}
