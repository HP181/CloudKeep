'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { DriveError } from './google-drive'

export type DriveUser = { name: string; email: string; picture?: string }
export type DriveStatus = 'loading' | 'connected' | 'disconnected'
type TokenPayload = { accessToken: string; expiresAt: number; user: DriveUser }

/**
 * Keeps the Google Drive connection across page reloads. The refresh token lives in an encrypted httpOnly cookie on
 * the server; this hook fetches short-lived access tokens from /api/auth/google/token and renews them before expiry.
 */
export function useDriveSession() {
  const [status, setStatus] = useState<DriveStatus>('loading')
  const [user, setUser] = useState<DriveUser | null>(null)
  const tokenRef = useRef<TokenPayload | null>(null)
  const inflight = useRef<Promise<TokenPayload> | null>(null)

  const fetchToken = useCallback(() => {
    inflight.current ??= fetch('/api/auth/google/token', { cache: 'no-store' })
      .then(async response => {
        if (response.status === 401) throw new DriveError('Google Drive is not connected.', 401)
        if (!response.ok) throw new DriveError('Could not reach Google to refresh your Drive session.', response.status)
        const payload = (await response.json()) as TokenPayload
        tokenRef.current = payload
        setUser(payload.user)
        setStatus('connected')
        return payload
      })
      .catch(error => {
        if (error instanceof DriveError && error.status === 401) {
          tokenRef.current = null
          setUser(null)
          setStatus('disconnected')
        }
        throw error
      })
      .finally(() => { inflight.current = null })
    return inflight.current
  }, [])

  /** Returns a valid access token, refreshing it when it is missing or about to expire. */
  const getAccessToken = useCallback(async () => {
    const current = tokenRef.current
    if (current && current.expiresAt - 60_000 > Date.now()) return current.accessToken
    return (await fetchToken()).accessToken
  }, [fetchToken])

  /** Call when Drive answers 401 even with a fresh token (access revoked in the Google account). */
  const invalidate = useCallback(() => { tokenRef.current = null }, [])

  useEffect(() => {
    fetchToken().catch(error => {
      if (!(error instanceof DriveError && error.status === 401)) setStatus('disconnected')
    })
  }, [fetchToken])

  const connect = useCallback(() => { window.location.assign('/api/auth/google/login') }, [])

  const disconnect = useCallback(async () => {
    await fetch('/api/auth/google/logout', { method: 'POST' }).catch(() => {})
    tokenRef.current = null
    setUser(null)
    setStatus('disconnected')
  }, [])

  return { status, user, getAccessToken, invalidate, connect, disconnect }
}
