// lib/supabaseClient.ts
import { createClient } from '@supabase/supabase-js'

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error('Missing Supabase URL or anon key')
}

// In-process per-key mutex lock replacing browser navigator.locks (Web Locks API).
// Mobile Safari and Android Chrome frequently stall or throw NavigatorLockAcquireTimeoutError
// across page refreshes / suspended tabs, causing getSession() to time out and appear signed out.
const lockQueues = new Map<string, Promise<unknown>>()

export async function inProcessAuthLock<R>(
  name: string,
  _acquireTimeout: number,
  fn: () => Promise<R>,
): Promise<R> {
  const prev = lockQueues.get(name) ?? Promise.resolve()
  let release!: () => void
  const current = new Promise<void>((resolve) => {
    release = resolve
  })
  const tail = prev.then(() => current)
  lockQueues.set(name, tail)
  await prev
  try {
    return await fn()
  } finally {
    release()
    if (lockQueues.get(name) === tail) {
      lockQueues.delete(name)
    }
  }
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    lock: inProcessAuthLock,
  },
})
