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

    // Initial session fetch — always settle even if refresh token or mobile Web Lock fails
    supabase.auth
      .getSession()
      .then(({ data: { session: nextSession }, error }) => {
        if (error) {
          console.warn('Supabase getSession returned an error; continuing unauthenticated:', error.message)
          settle(null)
          return
        }
        settle(nextSession)
      })
      .catch((error) => {
        console.warn('Supabase getSession rejected; continuing unauthenticated:', error)
        settle(null)
      })

    return () => {
      active = false
      window.clearTimeout(fallbackTimer)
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
