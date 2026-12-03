import type { Q } from '../db/client.js'
import { AppError, forbidden, notFound } from '../http/errors.js'

export type TenantRole = 'TENANT_OWNER' | 'TENANT_ADMIN' | 'MEMBER' | 'AUDITOR'
export type ProjectRole = 'PROJECT_MANAGER' | 'DOCUMENT_CONTROLLER' | 'CONTRIBUTOR' | 'READ_ONLY'
export interface Ctx { userId: string; tenantId: string; tenantRole: TenantRole; correlationId: string }

export type ProjectPerm = 'project.read' | 'member.add' | 'document.create' | 'version.publish' | 'rfi.create' | 'rfi.manage' | 'log.write' | 'log.approve' | 'qa.write' | 'qa.approve' | 'boq.write' | 'boq.approve' | 'cost.read' | 'cost.write' | 'change.create' | 'schedule.write' | 'progress.report'

// RBAC (deny by default). Tenant admins manage; auditors read only.
const PROJECT_MATRIX: Record<ProjectPerm, ProjectRole[]> = {
  'project.read': ['PROJECT_MANAGER', 'DOCUMENT_CONTROLLER', 'CONTRIBUTOR', 'READ_ONLY'],
  'member.add': ['PROJECT_MANAGER'],
  'document.create': ['PROJECT_MANAGER', 'DOCUMENT_CONTROLLER', 'CONTRIBUTOR'],
  'version.publish': ['PROJECT_MANAGER', 'DOCUMENT_CONTROLLER'],
  'rfi.create': ['PROJECT_MANAGER', 'DOCUMENT_CONTROLLER', 'CONTRIBUTOR'],
  'rfi.manage': ['PROJECT_MANAGER'],
  'log.write': ['PROJECT_MANAGER', 'DOCUMENT_CONTROLLER', 'CONTRIBUTOR'],
  'log.approve': ['PROJECT_MANAGER'],
  'qa.write': ['PROJECT_MANAGER', 'DOCUMENT_CONTROLLER', 'CONTRIBUTOR'],
  'qa.approve': ['PROJECT_MANAGER'],
  'boq.write': ['PROJECT_MANAGER', 'CONTRIBUTOR'],
  'boq.approve': ['PROJECT_MANAGER'],
  'cost.read': ['PROJECT_MANAGER', 'CONTRIBUTOR', 'READ_ONLY'],
  'cost.write': ['PROJECT_MANAGER'],
  'change.create': ['PROJECT_MANAGER', 'CONTRIBUTOR'],
  'schedule.write': ['PROJECT_MANAGER'],
  'progress.report': ['PROJECT_MANAGER', 'CONTRIBUTOR'],
}
const isAdmin = (r: TenantRole) => r === 'TENANT_OWNER' || r === 'TENANT_ADMIN'

export function requireTenant(ctx: Ctx, perm: 'project.create' | 'tenant.invite' | 'audit.read') {
  const ok = perm === 'audit.read' ? isAdmin(ctx.tenantRole) || ctx.tenantRole === 'AUDITOR' : isAdmin(ctx.tenantRole)
  if (!ok) throw forbidden(perm)
}

/**
 * ABAC: project must belong to ctx.tenant, then role check.
 * Cross-tenant or non-member → 404 (no existence leak, anti-IDOR).
 */
/** Like requireProject but returns the caller's project role (null for tenant admins/auditors without membership). */
export async function projectRole(q: Q, ctx: Ctx, projectId: string): Promise<ProjectRole | 'ADMIN' | null> {
  await requireProject(q, ctx, projectId, 'project.read')
  if (isAdmin(ctx.tenantRole)) return 'ADMIN'
  const r = await q.query<{ role: ProjectRole }>(`SELECT role FROM project_members WHERE project_id=$1 AND user_id=$2`, [projectId, ctx.userId])
  return r.rows[0]?.role ?? null
}

export async function requireProject(q: Q, ctx: Ctx, projectId: string, perm: ProjectPerm) {
  if (!isUuid(projectId)) throw notFound('Projeto')
  const { rows } = await q.query<{ id: string; role: ProjectRole | null }>(
    `SELECT p.id, pm.role FROM projects p
       LEFT JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = $3
      WHERE p.id = $1 AND p.tenant_id = $2`,
    [projectId, ctx.tenantId, ctx.userId],
  )
  const row = rows[0]
  if (!row) throw notFound('Projeto')
  if (isAdmin(ctx.tenantRole)) return
  if (ctx.tenantRole === 'AUDITOR' && perm === 'project.read') return
  if (!row.role) throw notFound('Projeto')
  if (!PROJECT_MATRIX[perm].includes(row.role)) throw forbidden(perm)
}

export const isUuid = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s)
export { AppError }
