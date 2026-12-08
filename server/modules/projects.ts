import type { Db } from '../db/client.js'
import type { Ctx, ProjectRole } from '../authz/policy.js'
import { requireProject, requireTenant } from '../authz/policy.js'
import { AppError } from '../http/errors.js'
import { audit } from './audit.js'

export async function createProject(db: Db, ctx: Ctx, input: { code: string; name: string }) {
  requireTenant(ctx, 'project.create')
  return db.tx(async (q) => {
    const dup = await q.query(`SELECT 1 FROM projects WHERE tenant_id=$1 AND code=$2`, [ctx.tenantId, input.code])
    if (dup.rows.length) throw new AppError(409, 'PROJECT_CODE_TAKEN', 'Já existe um projeto com este código.')
    const [p] = (await q.query<{ id: string }>(
      `INSERT INTO projects (tenant_id, code, name, created_by) VALUES ($1,$2,$3,$4) RETURNING id, code, name, created_at`,
      [ctx.tenantId, input.code, input.name, ctx.userId])).rows
    await q.query(`INSERT INTO project_members (tenant_id, project_id, user_id, role) VALUES ($1,$2,$3,'PROJECT_MANAGER')`,
      [ctx.tenantId, p.id, ctx.userId])
    await audit(q, ctx, { action: 'PROJECT_CREATED', entityType: 'Project', entityId: p.id, projectId: p.id, next: input })
    return p
  })
}

export async function listProjects(db: Db, ctx: Ctx) {
  const seesAll = ctx.tenantRole !== 'MEMBER'
  const { rows } = await db.query(
    `SELECT p.id, p.code, p.name, p.created_at, pm.role AS my_role FROM projects p
       LEFT JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = $2
      WHERE p.tenant_id = $1 AND ($3 OR pm.user_id IS NOT NULL) ORDER BY p.code`,
    [ctx.tenantId, ctx.userId, seesAll])
  return rows
}

export async function addProjectMember(db: Db, ctx: Ctx, projectId: string, input: { userId: string; role: ProjectRole }) {
  return db.tx(async (q) => {
    await requireProject(q, ctx, projectId, 'member.add')
    // User must already belong to THIS tenant (composite FK also enforces it).
    const m = await q.query(`SELECT 1 FROM memberships WHERE tenant_id=$1 AND user_id=$2 AND revoked_at IS NULL`, [ctx.tenantId, input.userId])
    if (!m.rows.length) throw new AppError(422, 'USER_NOT_IN_TENANT', 'O utilizador não pertence a esta organização.')
    const prev = (await q.query<{ role: string }>(`SELECT role FROM project_members WHERE project_id=$1 AND user_id=$2`, [projectId, input.userId])).rows[0]
    await q.query(
      `INSERT INTO project_members (tenant_id, project_id, user_id, role) VALUES ($1,$2,$3,$4)
       ON CONFLICT (project_id, user_id) DO UPDATE SET role = EXCLUDED.role`,
      [ctx.tenantId, projectId, input.userId, input.role])
    await audit(q, ctx, { action: prev ? 'PROJECT_MEMBER_ROLE_CHANGED' : 'PROJECT_MEMBER_ADDED', entityType: 'ProjectMember',
      entityId: input.userId, projectId, previous: prev ?? undefined, next: { role: input.role } })
    return { projectId, userId: input.userId, role: input.role }
  })
}

export async function listProjectMembers(db: Db, ctx: Ctx, projectId: string) {
  await requireProject(db, ctx, projectId, 'project.read')
  const { rows } = await db.query(
    `SELECT u.id, u.name, pm.role FROM project_members pm JOIN users u ON u.id = pm.user_id
      WHERE pm.project_id = $1 AND pm.tenant_id = $2 ORDER BY u.name`, [projectId, ctx.tenantId])
  return rows
}
