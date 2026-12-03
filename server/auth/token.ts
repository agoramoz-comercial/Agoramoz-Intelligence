import { createHmac, timingSafeEqual } from 'node:crypto'
import { AppError } from '../http/errors.js'

/** Signed session token. Tenant context comes ONLY from here (§11.2–3), never from the payload. */
export interface Claims { sub: string; tid: string; exp: number }

const b64 = (s: string | Buffer) => Buffer.from(s).toString('base64url')

export function assertSecret(secret: string | undefined): string {
  if (!secret || secret.length < 32) throw new Error('AGZ_AUTH_SECRET must be set (>= 32 chars)')
  return secret
}

export function sign(claims: Claims, secret: string): string {
  const body = b64(JSON.stringify(claims))
  return `${body}.${b64(createHmac('sha256', secret).update(body).digest())}`
}

export function verify(token: string, secret: string, now = Date.now()): Claims {
  const [body, mac] = token.split('.')
  const bad = () => new AppError(401, 'UNAUTHENTICATED', 'Sessão inválida ou expirada.')
  if (!body || !mac) throw bad()
  const expected = createHmac('sha256', secret).update(body).digest()
  const got = Buffer.from(mac, 'base64url')
  if (got.length !== expected.length || !timingSafeEqual(got, expected)) throw bad()
  let c: Claims
  try { c = JSON.parse(Buffer.from(body, 'base64url').toString()) } catch { throw bad() }
  if (typeof c.sub !== 'string' || typeof c.tid !== 'string' || !(c.exp > now / 1000)) throw bad()
  return c
}
