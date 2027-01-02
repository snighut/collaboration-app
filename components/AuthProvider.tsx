'use client'

import { createContext, useContext, useEffect, useState } from 'react'
import { supabase } from '../lib/supabaseClient'
import type { Session, User } from '@supabase/supabase-js'

interface AuthContextType {
  session: Session | null
  user: User | null
  loading: boolean
}

const AuthContext = createContext<AuthContextType>({ session: null, user: null, loading: true })
const AUTH_INIT_TIMEOUT_MS = 3500

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let active = true
    const fallbackTimer = window.setTimeout(() => {
      if (active) setLoading(false)
    }, AUTH_INIT_TIMEOUT_MS)

    const settle = (nextSession: Session | null) => {
      if (!active) return
      window.clearTimeout(fallbackTimer)
      setSession(nextSession)
      setUser(nextSession?.user ?? null)
      setLoading(false)
    }

    const { data: authListener } = supabase.auth.onAuthStateChange(
      (_event, nextSession) => {
        settle(nextSession)
      }
    )

    const syncSession = (isInitial: boolean) => {
      supabase.auth
        .getSession()
        .then(({ data: { session: nextSession }, error }) => {
          if (error) {
            console.warn('Supabase getSession returned an error:', error.message)
            if (isInitial) settle(null)
            return
          }
          settle(nextSession)
        })
        .catch((error) => {
          console.warn('Supabase getSession rejected:', error)
          if (isInitial) settle(null)
        })
    }

    // Initial session fetch — always settle even if refresh token fails
    syncSession(true)

    // Re-sync when mobile browsers restore a tab from bfcache or foreground it
    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted) syncSession(false)
    }
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') syncSession(false)
    }
    window.addEventListener('pageshow', handlePageShow)
    document.addEventListener('visibilitychange', handleVisibilityChange)

    return () => {
      active = false
      window.clearTimeout(fallbackTimer)
      window.removeEventListener('pageshow', handlePageShow)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      authListener.subscription.unsubscribe()
    }
  }, [])

  return (
    <AuthContext.Provider value={{ session, user, loading }}>
      {children}
    </AuthContext.Provider>
  )
}

export const useAuth = () => {
  return useContext(AuthContext)
}
