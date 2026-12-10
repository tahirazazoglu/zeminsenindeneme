import { useCallback, useEffect, useRef, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { messages, type Dashboard, type Operations } from './index'

export function usePilot(client: SupabaseClient | null, requestId: () => string, copy: Record<string, string> = messages) {
  const [identity, setIdentity] = useState<{ id: string; email?: string } | null | undefined>(client ? undefined : null)
  const member = identity ? identity.id : identity
  const [data, setData] = useState<Dashboard | null>(null)
  const [error, setErrorState] = useState('')
  // A background refresh may clear its own load error, never the result of a failed action.
  const errorSource = useRef<'load' | 'other'>('other')
  const setError = useCallback((message: string, source: 'load' | 'other' = 'other') => {
    errorSource.current = source
    setErrorState(message)
  }, [])
  const [busy, setBusy] = useState(false)
  const running = useRef(false)
  const refreshIndex = useRef(0)
  const retry = useRef(new Map<string, string>())

  useEffect(() => {
    if (!client) return
    const { data: { subscription } } = client.auth.onAuthStateChange((_event, session) => {
      setIdentity(session ? { id: session.user.id, email: session.user.email } : null)
    })
    return () => subscription.unsubscribe()
  }, [client])

  const refresh = useCallback(async () => {
    if (!client || !member) return
    const index = ++refreshIndex.current
    const { data: dashboard, error: failure } = await client.rpc('pilot_dashboard')
    if (index !== refreshIndex.current) return
    if (failure) setError(copy[failure.message] ?? copy.LOAD_FAILED, 'load')
    else {
      setData(dashboard as Dashboard)
      if (errorSource.current === 'load') setError('')
      return dashboard as Dashboard
    }
  }, [client, member, copy, setError])

  useEffect(() => {
    setData(null)
    setError('')
    retry.current.clear()
    if (!member) return
    void refresh()
    return () => { refreshIndex.current++ }
  }, [member, refresh])

  async function authenticate(email: string, token?: string) {
    if (!client || running.current) return false
    running.current = true
    setBusy(true)
    setError('')
    try {
      const address = email.trim().toLowerCase()
      const result = token
        ? await client.auth.verifyOtp({ email: address, token: token.trim(), type: 'email' })
        : await client.auth.signInWithOtp({ email: address, options: { shouldCreateUser: false } })
      if (result.error) {
        const { code, name } = result.error
        if (code === 'over_email_send_rate_limit' || code === 'over_request_rate_limit') {
          setError(copy.RATE_LIMITED)
        } else if (name === 'AuthRetryableFetchError') {
          setError(copy.CONNECTION_FAILED)
        } else {
          setError(token ? copy.CODE_INVALID : copy.CODE_NOT_SENT)
        }
        return false
      }
      return true
    } catch {
      setError(copy.CONNECTION_FAILED)
      return false
    } finally {
      running.current = false
      setBusy(false)
    }
  }

  async function act<K extends keyof Operations>(
    operation: K,
    payload: Operations[K],
    recover?: (reason: string) => boolean | Promise<boolean>,
  ) {
    if (!client || !member || running.current) return false
    running.current = true
    setBusy(true)
    setError('')
    const key = JSON.stringify([operation, payload])
    try {
      const id = retry.current.get(key) ?? requestId()
      retry.current.set(key, id)
      const { error: failure } = await client.rpc('pilot_action', { operation, payload, request_id: id })
      if (failure) {
        const message = copy[failure.message]
          ?? (failure.code === '23505' ? copy.ALREADY_EXISTS : /^(22|23)/.test(failure.code ?? '') ? copy.INVALID_INPUT : null)
        if (message) retry.current.delete(key)
        if (recover && await recover(failure.message)) return false
        setError(message ?? copy.ACTION_UNCONFIRMED)
        return false
      }
      retry.current.delete(key)
      await refresh()
      return true
    } catch {
      setError(copy.ACTION_UNCONFIRMED)
      return false
    } finally {
      running.current = false
      setBusy(false)
    }
  }

  async function signOut() {
    if (running.current || !client) return false
    const result = await client.auth.signOut({ scope: 'local' })
    if (result.error) setError(copy.SIGN_OUT_FAILED)
    return !result.error
  }

  const dismissError = useCallback(() => setError(''), [setError])

  return { member, email: identity?.email, data: data?.profile.id === member ? data : null, error, busy, authenticate, refresh, act, signOut, dismissError }
}
