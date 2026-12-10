import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'

const AuthContext = createContext(null)

// Duración máxima de sesión sincronizada con el backend: 60 minutos
export const SESSION_DURATION_MS = 60 * 60 * 1000

const EXPIRED_MESSAGE =
  'Tu sesión se desactivó automáticamente después de 60 minutos por seguridad. Inicia sesión nuevamente.'

/**
 * Provee el estado de sesión a toda la app.
 * - La autenticación depende de la cookie HttpOnly emitida por el servidor (60 min).
 * - Desactiva automáticamente la sesión al cumplirse 60 minutos o al recibir 401 del API.
 */
export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [isAuthenticated, setIsAuthenticated] = useState(false)
  const [isCheckingSession, setIsCheckingSession] = useState(true)
  const [sessionExpiresAt, setSessionExpiresAt] = useState(null)
  const [sessionExpiredMessage, setSessionExpiredMessage] = useState('')

  const isExpiringRef = useRef(false)
  const nativeFetchRef = useRef(null)

  if (!nativeFetchRef.current && typeof window !== 'undefined' && window.fetch) {
    nativeFetchRef.current = window.fetch.bind(window)
  }

  const expireSession = useCallback(async (customMessage = EXPIRED_MESSAGE) => {
    if (isExpiringRef.current) return
    isExpiringRef.current = true

    try {
      const fetchFn = nativeFetchRef.current || window.fetch.bind(window)
      await fetchFn('/api/auth/logout', {
        method: 'POST',
        credentials: 'include',
      }).catch(() => {})
    } finally {
      setUser(null)
      setIsAuthenticated(false)
      setSessionExpiresAt(null)
      setSessionExpiredMessage(customMessage)
      isExpiringRef.current = false
    }
  }, [])

  // Restaurar sesión existente al montar la aplicación
  useEffect(() => {
    let isMounted = true

    const restoreSession = async () => {
      try {
        const fetchFn = nativeFetchRef.current || window.fetch.bind(window)
        const res = await fetchFn('/api/auth/session', { credentials: 'include' })

        if (!res.ok) {
          return
        }

        const data = await res.json()
        const sessionUser = data?.data?.user ?? null
        const rawExpiresAt = Number(data?.data?.expiresAt)
        const resolvedExpiresAt =
          Number.isFinite(rawExpiresAt) && rawExpiresAt > 0
            ? rawExpiresAt
            : Date.now() + SESSION_DURATION_MS

        if (resolvedExpiresAt <= Date.now()) {
          if (isMounted) {
            await expireSession()
          }
          return
        }

        if (isMounted && sessionUser) {
          setUser(sessionUser)
          setSessionExpiresAt(resolvedExpiresAt)
          setIsAuthenticated(true)
        }
      } catch {
        // No se pudo restaurar la sesión; se queda en estado anónimo.
      } finally {
        if (isMounted) {
          setIsCheckingSession(false)
        }
      }
    }

    restoreSession()

    return () => {
      isMounted = false
    }
  }, [expireSession])

  // Temporizador exacto de 60 minutos + verificación al reactivar pestaña/equipo
  useEffect(() => {
    if (!isAuthenticated || !sessionExpiresAt) return undefined

    const checkExpiration = () => {
      if (Date.now() >= sessionExpiresAt) {
        expireSession()
      }
    }

    const remainingMs = sessionExpiresAt - Date.now()
    if (remainingMs <= 0) {
      expireSession()
      return undefined
    }

    const timeoutId = window.setTimeout(() => {
      expireSession()
    }, remainingMs)

    const intervalId = window.setInterval(checkExpiration, 15_000)

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        checkExpiration()
      }
    }

    document.addEventListener('visibilitychange', handleVisibilityChange)
    window.addEventListener('focus', checkExpiration)

    return () => {
      window.clearTimeout(timeoutId)
      window.clearInterval(intervalId)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      window.removeEventListener('focus', checkExpiration)
    }
  }, [isAuthenticated, sessionExpiresAt, expireSession])

  // Interceptor global para cerrar sesión inmediatamente si el backend responde 401
  useEffect(() => {
    if (!isAuthenticated || typeof window === 'undefined' || !nativeFetchRef.current) {
      return undefined
    }

    const baseFetch = nativeFetchRef.current

    const interceptedFetch = async (input, init) => {
      const requestUrl = typeof input === 'string' ? input : input?.url || ''
      const isApiCall = requestUrl.startsWith('/api/') || requestUrl.includes('/api/')
      const nextInit =
        isApiCall && (!init || init.credentials === undefined)
          ? { ...init, credentials: 'include' }
          : init

      const response = await baseFetch(input, nextInit)

      if (
        response.status === 401 &&
        isApiCall &&
        !requestUrl.includes('/api/auth/login') &&
        !requestUrl.includes('/api/auth/logout')
      ) {
        expireSession()
      }

      return response
    }

    window.fetch = interceptedFetch

    return () => {
      if (window.fetch === interceptedFetch) {
        window.fetch = baseFetch
      }
    }
  }, [isAuthenticated, expireSession])

  /** Llama a esto cuando el usuario se autentique exitosamente. */
  const login = useCallback((authenticatedUser, expiresAt) => {
    const numericExpiry = Number(expiresAt)
    const resolvedExpiresAt =
      Number.isFinite(numericExpiry) && numericExpiry > Date.now()
        ? numericExpiry
        : Date.now() + SESSION_DURATION_MS

    setUser(authenticatedUser)
    setSessionExpiresAt(resolvedExpiresAt)
    setSessionExpiredMessage('')
    setIsAuthenticated(true)
  }, [])

  /** Llama a esto en el botón de cerrar sesión. */
  const logout = useCallback(async () => {
    try {
      const fetchFn = nativeFetchRef.current || window.fetch.bind(window)
      await fetchFn('/api/auth/logout', {
        method: 'POST',
        credentials: 'include',
      })
    } finally {
      setUser(null)
      setIsAuthenticated(false)
      setSessionExpiresAt(null)
      setSessionExpiredMessage('')
    }
  }, [])

  const clearSessionExpiredMessage = useCallback(() => {
    setSessionExpiredMessage('')
  }, [])

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated,
        isCheckingSession,
        sessionExpiresAt,
        sessionExpiredMessage,
        clearSessionExpiredMessage,
        login,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

/** Hook para consumir el contexto fácilmente en cualquier componente */
export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth debe usarse dentro de <AuthProvider>')
  return ctx
}
