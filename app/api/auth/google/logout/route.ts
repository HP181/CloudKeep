import { NextResponse, type NextRequest } from 'next/server'
import { SESSION_COOKIE, unsealSession } from '@/lib/session'

export async function POST(request: NextRequest) {
  const session = unsealSession(request.cookies.get(SESSION_COOKIE)?.value)
  if (session) {
    // Revoke the grant at Google so the stored refresh token can never be reused.
    await fetch('https://oauth2.googleapis.com/revoke', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token: session.refreshToken }),
    }).catch(() => {})
  }
  const response = NextResponse.json({ ok: true })
  response.cookies.delete(SESSION_COOKIE)
  return response
}
