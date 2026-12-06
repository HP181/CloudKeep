// Server-only: imported by route handlers in app/api/auth/google.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'

// Encrypted, httpOnly cookie holding the Google refresh token, so the Drive connection survives page reloads.
export const SESSION_COOKIE = 'ck_drive_session'
export const STATE_COOKIE = 'ck_oauth_state'
export const SESSION_MAX_AGE = 60 * 60 * 24 * 180 // 180 days

export type DriveSession = {
  refreshToken: string
  user: { name: string; email: string; picture?: string }
}

function key() {
  const secret = process.env.SESSION_SECRET
  if (!secret || secret.length < 32) throw new Error('SESSION_SECRET must be set (at least 32 characters).')
  return createHash('sha256').update(secret).digest()
}

export function sealSession(session: DriveSession): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key(), iv)
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(session), 'utf8'), cipher.final()])
  return [iv, cipher.getAuthTag(), encrypted].map(part => part.toString('base64url')).join('.')
}

export function unsealSession(value: string | undefined): DriveSession | null {
  if (!value) return null
  try {
    const [iv, tag, encrypted] = value.split('.').map(part => Buffer.from(part, 'base64url'))
    const decipher = createDecipheriv('aes-256-gcm', key(), iv)
    decipher.setAuthTag(tag)
    return JSON.parse(Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8'))
  } catch {
    return null
  }
}

export const cookieOptions = (maxAge: number) => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'lax' as const,
  path: '/',
  maxAge,
})

export function googleConfig(request: Request) {
  const clientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET
  if (!clientId || !clientSecret) throw new Error('NEXT_PUBLIC_GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must be set.')
  const origin = process.env.APP_URL?.replace(/\/$/, '') || new URL(request.url).origin
  return { clientId, clientSecret, redirectUri: `${origin}/api/auth/google/callback` }
}
