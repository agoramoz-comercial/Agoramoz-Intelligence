import { randomBytes, scrypt as _scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
const scrypt = promisify(_scrypt) as (p: string, s: Buffer, n: number, o: object) => Promise<Buffer>
const P = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }

export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16)
  const key = await scrypt(pw, salt, 32, P)
  return `scrypt$${P.N}$${salt.toString('base64')}$${key.toString('base64')}`
}

export async function verifyPassword(pw: string, stored: string | null): Promise<boolean> {
  // Always do the work, even for unknown users, to avoid timing-based user enumeration.
  const [, , s, k] = (stored ?? `scrypt$0$${randomBytes(16).toString('base64')}$${randomBytes(32).toString('base64')}`).split('$')
  const key = await scrypt(pw, Buffer.from(s, 'base64'), 32, P)
  const ref = Buffer.from(k, 'base64')
  return !!stored && ref.length === key.length && timingSafeEqual(ref, key)
}

/** Fixed-window limiter per key (in-memory; replace with shared store when horizontally scaled). */
export class RateLimiter {
  private hits = new Map<string, { n: number; until: number }>()
  constructor(private max = 5, private windowMs = 15 * 60_000) {}
  check(key: string, now = Date.now()): boolean {
    const h = this.hits.get(key)
    if (!h || h.until < now) { this.hits.set(key, { n: 1, until: now + this.windowMs }); return true }
    h.n++
    return h.n <= this.max
  }
  reset(key: string) { this.hits.delete(key) }
}
