import { randomBytes } from 'node:crypto'
import { NextResponse } from 'next/server'
import { cookieOptions, googleConfig, STATE_COOKIE } from '@/lib/session'

const SCOPES = ['openid', 'email', 'profile', 'https://www.googleapis.com/auth/drive.file']

export async function GET(request: Request) {
  let config
  try {
    config = googleConfig(request)
  } catch {
    return NextResponse.redirect(new URL('/?drive_error=not_configured', request.url))
  }
  const state = randomBytes(24).toString('base64url')
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth')
  url.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: 'code',
    scope: SCOPES.join(' '),
    access_type: 'offline', // returns a refresh token so the connection persists
    prompt: 'consent',
    include_granted_scopes: 'true',
    state,
  }).toString()

  const response = NextResponse.redirect(url)
  response.cookies.set(STATE_COOKIE, state, cookieOptions(60 * 10))
  return response
}
