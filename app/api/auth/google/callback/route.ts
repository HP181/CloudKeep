import { NextResponse, type NextRequest } from 'next/server'
import { cookieOptions, googleConfig, sealSession, SESSION_COOKIE, SESSION_MAX_AGE, STATE_COOKIE } from '@/lib/session'

const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file'

function finish(request: NextRequest, query: string) {
  const response = NextResponse.redirect(new URL(`/?${query}`, request.url))
  response.cookies.delete(STATE_COOKIE)
  return response
}

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams
  if (params.get('error')) return finish(request, `drive_error=${encodeURIComponent(params.get('error')!)}`)

  const code = params.get('code')
  const state = params.get('state')
  if (!code || !state || state !== request.cookies.get(STATE_COOKIE)?.value) return finish(request, 'drive_error=invalid_state')

  let config
  try {
    config = googleConfig(request)
  } catch {
    return finish(request, 'drive_error=not_configured')
  }

  const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: config.clientId,
      client_secret: config.clientSecret,
      redirect_uri: config.redirectUri,
      grant_type: 'authorization_code',
    }),
  })
  const tokens = await tokenResponse.json()
  if (!tokenResponse.ok) return finish(request, `drive_error=${encodeURIComponent(tokens.error || 'token_exchange_failed')}`)
  if (!String(tokens.scope ?? '').split(' ').includes(DRIVE_SCOPE)) return finish(request, 'drive_error=drive_permission_missing')
  if (!tokens.refresh_token) return finish(request, 'drive_error=no_refresh_token')

  // The ID token came straight from Google's token endpoint over TLS, so its claims can be read without verifying the signature.
  let user = { name: '', email: '', picture: undefined as string | undefined }
  try {
    const claims = JSON.parse(Buffer.from(String(tokens.id_token).split('.')[1], 'base64url').toString('utf8'))
    user = { name: claims.name ?? claims.email ?? '', email: claims.email ?? '', picture: claims.picture }
  } catch {}

  const response = finish(request, 'drive=connected')
  response.cookies.set(SESSION_COOKIE, sealSession({ refreshToken: tokens.refresh_token, user }), cookieOptions(SESSION_MAX_AGE))
  return response
}
