import type { Q } from '../db/client.js'
import type { Ctx } from '../authz/policy.js'
import { requireTenant, requireProject } from '../authz/policy.js'

export interface AuditInput {
  action: string
  entityType: string
  entityId: string | null
  projectId?: string | null
  previous?: unknown
  next?: unknown
  reason?: string | null
}

/** Must be called inside the same transaction as the mutation it records. */
export async function audit(q: Q, ctx: Pick<Ctx, 'tenantId' | 'userId' | 'correlationId'>, e: AuditInput) {
  await q.query(
    `INSERT INTO audit_events (tenant_id, project_id, actor_id, action, entity_type, entity_id,
       previous_state, new_state, reason, correlation_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [ctx.tenantId, e.projectId ?? null, ctx.userId, e.action, e.entityType, e.entityId,
     e.previous === undefined ? null : JSON.stringify(e.previous),
     e.next === undefined ? null : JSON.stringify(e.next), e.reason ?? null, ctx.correlationId],
  )
}

export async function listAudit(q: Q, ctx: Ctx, projectId?: string) {
  requireTenant(ctx, 'audit.read')
  if (projectId) await requireProject(q, ctx, projectId, 'project.read')
  const { rows } = await q.query(
    `SELECT id, project_id, actor_id, action, entity_type, entity_id, previous_state, new_state,
            reason, correlation_id, created_at
       FROM audit_events WHERE tenant_id = $1 AND ($2::uuid IS NULL OR project_id = $2)
      ORDER BY created_at DESC, id LIMIT 200`,
    [ctx.tenantId, projectId ?? null],
  )
  return rows
}
