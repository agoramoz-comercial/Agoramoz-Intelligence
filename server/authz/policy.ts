import type { Q } from '../db/client.js'
import { AppError, forbidden, notFound } from '../http/errors.js'

export type TenantRole = 'TENANT_OWNER' | 'TENANT_ADMIN' | 'MEMBER' | 'AUDITOR'
export type ProjectRole = 'PROJECT_MANAGER' | 'DOCUMENT_CONTROLLER' | 'CONTRIBUTOR' | 'READ_ONLY'
export interface Ctx { userId: string; tenantId: string; tenantRole: TenantRole; correlationId: string }

export type ProjectPerm = 'project.read' | 'member.add' | 'document.create' | 'version.publish'

// RBAC (deny by default). Tenant admins manage; auditors read only.
const PROJECT_MATRIX: Record<ProjectPerm, ProjectRole[]> = {
  'project.read': ['PROJECT_MANAGER', 'DOCUMENT_CONTROLLER', 'CONTRIBUTOR', 'READ_ONLY'],
  'member.add': ['PROJECT_MANAGER'],
  'document.create': ['PROJECT_MANAGER', 'DOCUMENT_CONTROLLER', 'CONTRIBUTOR'],
  'version.publish': ['PROJECT_MANAGER', 'DOCUMENT_CONTROLLER'],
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
