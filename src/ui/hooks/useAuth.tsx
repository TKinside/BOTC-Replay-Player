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
import {
  REGISTRATION_MODES,
  type AuthUser,
  type RegistrationMode,
  type SiteCapabilities,
} from '@/lib/accountContent'
import {
  isFullSiteShutdown,
  isMaintenanceBlocking,
} from '@/lib/siteMaintenance'
import {
  AUTH_CHANGED_EVENT,
  EMPTY_CAPABILITIES,
  areSiteCapabilitiesEqual,
  fetchCurrentUser,
  fetchSiteCapabilities,
  logoutAccount,
  toSiteCapabilities,
} from '../lib/authApi'

export interface CapabilitiesLayoutHint {
  available: boolean
  auth: boolean
  social: boolean
  sync: boolean
  media: boolean
  registrationMode: RegistrationMode
}

export interface AuthContextValue {
  loading: boolean
  capabilities: SiteCapabilities
  /** Session-cached layout hint strictly for initial 3/4-item top-nav stability; never unlocks features. */
  capabilitiesHint: CapabilitiesLayoutHint | null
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
  capabilitiesHint: null,
  authAvailable: false,
  maintenanceBlocking: false,
  user: null,
  refresh: async () => {},
  setUser: () => {},
  logout: async () => {},
})

const MAINTENANCE_POLL_INTERVAL_MS = 60_000
const CAPS_HINT_STORAGE_KEY = 'botc:caps-hint:v1'

function loadCapabilitiesLayoutHint(): CapabilitiesLayoutHint | null {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return null
    const raw = window.sessionStorage.getItem(CAPS_HINT_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<CapabilitiesLayoutHint> | null
    if (!parsed || typeof parsed !== 'object') return null
    const registrationMode =
      typeof parsed.registrationMode === 'string' &&
      (REGISTRATION_MODES as readonly string[]).includes(parsed.registrationMode)
        ? (parsed.registrationMode as RegistrationMode)
        : 'closed'
    return {
      available: Boolean(parsed.available),
      auth: Boolean(parsed.auth),
      social: Boolean(parsed.social),
      sync: Boolean(parsed.sync),
      media: Boolean(parsed.media),
      registrationMode,
    }
  } catch {
    return null
  }
}

function saveCapabilitiesLayoutHint(caps: SiteCapabilities): void {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return
    const hint: CapabilitiesLayoutHint = {
      available: caps.available,
      auth: caps.auth,
      social: caps.social,
      sync: caps.sync,
      media: caps.media,
      registrationMode: caps.registrationMode,
    }
    window.sessionStorage.setItem(CAPS_HINT_STORAGE_KEY, JSON.stringify(hint))
  } catch {
    // Ignore storage errors in private/sandboxed browsing contexts.
  }
}

/** Provides server capabilities and current user session state across the app. */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true)
  const [capabilities, setCapabilities] = useState<SiteCapabilities>(EMPTY_CAPABILITIES)
  const [capabilitiesHint, setCapabilitiesHint] = useState<CapabilitiesLayoutHint | null>(
    loadCapabilitiesLayoutHint,
  )
  const [user, setUser] = useState<AuthUser | null>(null)
  const everAvailableRef = useRef(false)
  const capabilitiesRef = useRef<SiteCapabilities>(EMPTY_CAPABILITIES)
  const lastPollMsRef = useRef(0)
  const fullShutdownReloadingRef = useRef(false)

  const commitCapabilities = useCallback((next: SiteCapabilities) => {
    if (areSiteCapabilitiesEqual(capabilitiesRef.current, next)) {
      return
    }
    capabilitiesRef.current = next
    setCapabilities(next)
  }, [])

  const refresh = useCallback(
    async (signal?: AbortSignal) => {
      const res = await fetchSiteCapabilities(signal)
      if (signal?.aborted) return
      lastPollMsRef.current = Date.now()
      const caps = toSiteCapabilities(res)
      if (caps.available) {
        everAvailableRef.current = true
      }
      saveCapabilitiesLayoutHint(caps)
      setCapabilitiesHint({
        available: caps.available,
        auth: caps.auth,
        social: caps.social,
        sync: caps.sync,
        media: caps.media,
        registrationMode: caps.registrationMode,
      })
      commitCapabilities(caps)
      if (caps.available && caps.auth) {
        if (!isMaintenanceBlocking(caps.maintenance)) {
          if (typeof res.authenticated === 'boolean') {
            setUser(res.authenticated ? (res.user ?? null) : null)
          } else {
            const current = await fetchCurrentUser(signal)
            if (signal?.aborted) return
            setUser(current)
          }
        }
        // When maintenance is blocking, preserve the currently displayed user session.
      } else {
        setUser(null)
      }
      setLoading(false)
    },
    [commitCapabilities],
  )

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
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
        return
      }
      lastPollMsRef.current = Date.now()
      const res = await fetchSiteCapabilities()
      const next = toSiteCapabilities(res)
      const prev = capabilitiesRef.current
      const prevBlocking = isMaintenanceBlocking(prev.maintenance)
      const nextBlocking = isMaintenanceBlocking(next.maintenance)
      const prevStarted = prev.maintenance?.startedAt ?? null
      const nextStarted = next.maintenance?.startedAt ?? null
      const prevMode = prev.maintenance?.mode ?? null
      const nextMode = next.maintenance?.mode ?? null
      if (
        prev.available !== next.available ||
        prevBlocking !== nextBlocking ||
        prevStarted !== nextStarted ||
        prevMode !== nextMode
      ) {
        await refresh()
        return
      }
      saveCapabilitiesLayoutHint(next)
      commitCapabilities(next)
    }

    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return
      void poll()
    }, MAINTENANCE_POLL_INTERVAL_MS)
    const onVisibility = () => {
      if (document.visibilityState !== 'visible') return
      if (Date.now() - lastPollMsRef.current < MAINTENANCE_POLL_INTERVAL_MS) return
      void poll()
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [commitCapabilities, refresh])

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

  useEffect(() => {
    if (loading || !isFullSiteShutdown(capabilities.maintenance)) return
    if (typeof window === 'undefined' || fullShutdownReloadingRef.current) return
    const base = (import.meta.env.BASE_URL || '/').replace(/\/$/, '')
    const rawPath = window.location.pathname
    const relPath =
      base && rawPath.startsWith(base) ? rawPath.slice(base.length) || '/' : rawPath
    if (relPath === '/admin' || relPath.startsWith('/admin/')) return
    fullShutdownReloadingRef.current = true
    window.location.reload()
  }, [loading, capabilities.maintenance])

  const value = useMemo<AuthContextValue>(
    () => ({
      loading,
      capabilities,
      capabilitiesHint,
      authAvailable: capabilities.available && capabilities.auth,
      maintenanceBlocking,
      user,
      refresh: () => refresh(),
      setUser,
      logout,
    }),
    [loading, capabilities, capabilitiesHint, maintenanceBlocking, user, refresh, logout],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue {
  return useContext(AuthContext)
}
