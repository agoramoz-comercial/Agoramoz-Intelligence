import type { Db, Q } from '../db/client.js'
import type { Ctx, TenantRole } from '../authz/policy.js'
import { requireTenant } from '../authz/policy.js'
import { audit } from './audit.js'

/** Platform-level provisioning (not exposed over the tenant API). */
export async function createTenantWithOwner(db: Db, t: { tenantName: string; email: string; name: string }) {
  return db.tx(async (q) => {
    const [tenant] = (await q.query<{ id: string }>(`INSERT INTO tenants (name) VALUES ($1) RETURNING id`, [t.tenantName])).rows
    const user = await upsertUser(q, t.email, t.name)
    await q.query(`INSERT INTO memberships (tenant_id, user_id, role) VALUES ($1,$2,'TENANT_OWNER')`, [tenant.id, user.id])
    await audit(q, { tenantId: tenant.id, userId: user.id, correlationId: 'provisioning' }, {
      action: 'TENANT_CREATED', entityType: 'Tenant', entityId: tenant.id, next: { name: t.tenantName },
    })
    return { tenantId: tenant.id, ownerId: user.id }
  })
}

async function upsertUser(q: Q, email: string, name: string) {
  const { rows } = await q.query<{ id: string }>(
    `INSERT INTO users (email, name) VALUES (lower($1), $2)
     ON CONFLICT (email) DO UPDATE SET email = EXCLUDED.email RETURNING id`, [email, name])
  return rows[0]
}

export async function inviteMember(db: Db, ctx: Ctx, input: { email: string; name: string; role: TenantRole }) {
  requireTenant(ctx, 'tenant.invite')
  if (input.role === 'TENANT_OWNER' && ctx.tenantRole !== 'TENANT_OWNER') {
    const { forbidden } = await import('../http/errors.js')
    throw forbidden('tenant.grant_owner')
  }
  return db.tx(async (q) => {
    const user = await upsertUser(q, input.email, input.name)
    const { rows } = await q.query(
      `INSERT INTO memberships (tenant_id, user_id, role) VALUES ($1,$2,$3)
       ON CONFLICT DO NOTHING RETURNING user_id`, [ctx.tenantId, user.id, input.role])
    if (rows.length) await audit(q, ctx, { action: 'MEMBER_INVITED', entityType: 'Membership', entityId: user.id, next: { role: input.role } })
    return { userId: user.id, created: rows.length > 0 }
  })
}
