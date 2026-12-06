import { NextResponse, type NextRequest } from 'next/server'
import { googleConfig, SESSION_COOKIE, unsealSession } from '@/lib/session'

// Exchanges the stored refresh token for a short-lived access token the browser uses to talk to Drive directly.
export async function GET(request: NextRequest) {
  const session = unsealSession(request.cookies.get(SESSION_COOKIE)?.value)
  if (!session) return NextResponse.json({ error: 'not_connected' }, { status: 401, headers: { 'Cache-Control': 'no-store' } })

  let config
  try {
    config = googleConfig(request)
  } catch {
    return NextResponse.json({ error: 'not_configured' }, { status: 500 })
  }

  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      refresh_token: session.refreshToken,
      grant_type: 'refresh_token',
    }),
  })
  const tokens = await response.json()

  if (!response.ok) {
    // invalid_grant = access was revoked or the refresh token expired: drop the session.
    const result = NextResponse.json({ error: tokens.error || 'refresh_failed' }, { status: tokens.error === 'invalid_grant' ? 401 : 502, headers: { 'Cache-Control': 'no-store' } })
    if (tokens.error === 'invalid_grant') result.cookies.delete(SESSION_COOKIE)
    return result
  }

  return NextResponse.json(
    { accessToken: tokens.access_token, expiresAt: Date.now() + (tokens.expires_in ?? 3600) * 1000, user: session.user },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}
