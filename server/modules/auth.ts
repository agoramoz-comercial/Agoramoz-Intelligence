import type { Db } from '../db/client.js'
import { hashPassword, verifyPassword, RateLimiter } from '../auth/password.js'
import { sign } from '../auth/token.js'
import { AppError } from '../http/errors.js'
import { audit } from './audit.js'

const TTL_S = 8 * 3600
const invalid = () => new AppError(401, 'INVALID_CREDENTIALS', 'E-mail ou senha incorretos.')

interface Membership { tenant_id: string; tenant_name: string; role: string }

async function session(secret: string, user: { id: string; email: string; name: string }, m: Membership) {
  const exp = Math.floor(Date.now() / 1000) + TTL_S
  return {
    token: sign({ sub: user.id, tid: m.tenant_id, exp }, secret),
    expiresAt: new Date(exp * 1000).toISOString(),
    user: { id: user.id, email: user.email, name: user.name },
    tenant: { id: m.tenant_id, name: m.tenant_name, role: m.role },
  }
}

export function authService(db: Db, secret: string, limiter = new RateLimiter()) {
  return {
    /** Self-service signup: creates the organization (tenant) with the user as TENANT_OWNER. */
    async signup(i: { name: string; email: string; password: string; company: string }) {
      const hash = await hashPassword(i.password)
      const res = await db.tx(async (q) => {
        const exists = await q.query(`SELECT 1 FROM users WHERE email = lower($1)`, [i.email])
        // Generic answer: do not reveal whether the email is registered.
        if (exists.rows.length) throw new AppError(409, 'SIGNUP_NOT_POSSIBLE', 'Não foi possível criar a conta com estes dados.', undefined, 'SIGN_IN_OR_RESET_PASSWORD')
        const [t] = (await q.query<{ id: string; name: string }>(`INSERT INTO tenants (name) VALUES ($1) RETURNING id, name`, [i.company])).rows
        const [u] = (await q.query<{ id: string; email: string; name: string }>(
          `INSERT INTO users (email, name, password_hash, password_updated_at) VALUES (lower($1),$2,$3,now()) RETURNING id, email, name`,
          [i.email, i.name, hash])).rows
        await q.query(`INSERT INTO memberships (tenant_id, user_id, role) VALUES ($1,$2,'TENANT_OWNER')`, [t.id, u.id])
        await audit(q, { tenantId: t.id, userId: u.id, correlationId: 'signup' },
          { action: 'TENANT_CREATED', entityType: 'Tenant', entityId: t.id, next: { name: i.company, via: 'signup' } })
        return { u, m: { tenant_id: t.id, tenant_name: t.name, role: 'TENANT_OWNER' } }
      })
      return session(secret, res.u, res.m)
    },

    async login(i: { email: string; password: string; tenantId?: string }, ip: string, cid: string) {
      const email = i.email.toLowerCase()
      if (!limiter.check(`${email}|${ip}`))
        throw new AppError(429, 'TOO_MANY_ATTEMPTS', 'Demasiadas tentativas. Tente novamente dentro de 15 minutos.')
      const u = (await db.query<{ id: string; email: string; name: string; password_hash: string | null }>(
        `SELECT id, email, name, password_hash FROM users WHERE email = $1`, [email])).rows[0]
      const ok = await verifyPassword(i.password, u?.password_hash ?? null)
      const ms = u ? (await db.query<Membership>(
        `SELECT m.tenant_id, t.name AS tenant_name, m.role FROM memberships m JOIN tenants t ON t.id = m.tenant_id
          WHERE m.user_id = $1 AND m.revoked_at IS NULL ORDER BY t.name`, [u.id])).rows : []
      if (!u || !ok || !ms.length) {
        if (u && ms[0]) await db.tx((q) => audit(q, { tenantId: ms[0].tenant_id, userId: u.id, correlationId: cid },
          { action: 'LOGIN_FAILED', entityType: 'User', entityId: u.id, next: { ip } }))
        throw invalid()
      }
      const m = i.tenantId ? ms.find((x) => x.tenant_id === i.tenantId) : ms.length === 1 ? ms[0] : undefined
      if (!m) throw new AppError(409, 'TENANT_SELECTION_REQUIRED', 'Escolha a organização.',
        { tenants: ms.map((x) => ({ id: x.tenant_id, name: x.tenant_name })) }, 'RESUBMIT_WITH_TENANT_ID')
      limiter.reset(`${email}|${ip}`)
      await db.tx((q) => audit(q, { tenantId: m.tenant_id, userId: u.id, correlationId: cid },
        { action: 'LOGIN_SUCCEEDED', entityType: 'User', entityId: u.id, next: { ip } }))
      return session(secret, u, m)
    },

    async tenants(userId: string) {
      const { rows } = await db.query<Membership>(
        `SELECT m.tenant_id, t.name AS tenant_name, m.role FROM memberships m JOIN tenants t ON t.id = m.tenant_id
          WHERE m.user_id = $1 AND m.revoked_at IS NULL ORDER BY t.name`, [userId])
      return rows.map((m) => ({ id: m.tenant_id, name: m.tenant_name, role: m.role }))
    },

    /** Re-issues a session for another organization the user belongs to (membership re-checked server-side). */
    async switchTenant(userId: string, fromTenantId: string, tenantId: string, cid: string) {
      const u = (await db.query<{ id: string; email: string; name: string }>(`SELECT id, email, name FROM users WHERE id = $1`, [userId])).rows[0]
      const m = (await db.query<Membership>(
        `SELECT m.tenant_id, t.name AS tenant_name, m.role FROM memberships m JOIN tenants t ON t.id = m.tenant_id
          WHERE m.user_id = $1 AND m.revoked_at IS NULL AND m.tenant_id::text = $2`, [userId, tenantId])).rows[0]
      if (!u || !m) throw new AppError(404, 'NOT_FOUND', 'Organização não encontrado.')
      await db.tx((q) => audit(q, { tenantId: m.tenant_id, userId, correlationId: cid },
        { action: 'TENANT_SWITCHED', entityType: 'User', entityId: userId, previous: { tenantId: fromTenantId } }))
      return session(secret, u, m)
    },

    async me(userId: string, tenantId: string) {
      const r = (await db.query<{ id: string; email: string; name: string; tenant_name: string; role: string }>(
        `SELECT u.id, u.email, u.name, t.name AS tenant_name, m.role FROM users u
           JOIN memberships m ON m.user_id = u.id AND m.tenant_id = $2 AND m.revoked_at IS NULL JOIN tenants t ON t.id = m.tenant_id
          WHERE u.id = $1`, [userId, tenantId])).rows[0]
      if (!r) throw new AppError(401, 'UNAUTHENTICATED', 'Sessão inválida ou expirada.')
      return { user: { id: r.id, email: r.email, name: r.name }, tenant: { id: tenantId, name: r.tenant_name, role: r.role } }
    },
  }
}
