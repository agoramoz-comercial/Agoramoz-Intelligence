import type { Db } from '../db/client.js'
import type { Ctx } from '../authz/policy.js'
import { requireProject, projectRole, isUuid } from '../authz/policy.js'
import { AppError, notFound, forbidden } from '../http/errors.js'
import { audit } from './audit.js'
import { addAttachment, listAttachments, type AttDeps, type AttMeta } from './attachments.js'

export type RfiStatus = 'DRAFT' | 'OPEN' | 'ANSWER_PENDING' | 'ANSWERED' | 'UNDER_REVIEW' | 'CLOSED' | 'VOID'
export type RfiAction = 'submit' | 'acknowledge' | 'answer' | 'review' | 'reopen' | 'close' | 'void'

/** State machine (§6.9). who: 'author' = creator, 'assignee', 'pm' = PROJECT_MANAGER or tenant admin. */
const T: Record<RfiAction, { from: RfiStatus[]; to: RfiStatus; who: ('author' | 'assignee' | 'pm')[]; needs?: 'body' | 'reason' }> = {
  submit:      { from: ['DRAFT'], to: 'OPEN', who: ['author', 'pm'] },
  acknowledge: { from: ['OPEN'], to: 'ANSWER_PENDING', who: ['assignee', 'pm'] },
  answer:      { from: ['OPEN', 'ANSWER_PENDING'], to: 'ANSWERED', who: ['assignee', 'pm'], needs: 'body' },
  review:      { from: ['ANSWERED'], to: 'UNDER_REVIEW', who: ['author', 'pm'] },
  reopen:      { from: ['UNDER_REVIEW'], to: 'ANSWER_PENDING', who: ['author', 'pm'], needs: 'reason' },
  close:       { from: ['ANSWERED', 'UNDER_REVIEW'], to: 'CLOSED', who: ['author', 'pm'] },
  void:        { from: ['DRAFT', 'OPEN', 'ANSWER_PENDING', 'ANSWERED', 'UNDER_REVIEW'], to: 'VOID', who: ['pm'], needs: 'reason' },
}
export const RFI_ACTIONS = Object.keys(T) as RfiAction[]

export interface RfiInput {
  subject: string; question: string; discipline?: string; location?: string
  dueAt?: string; assigneeId?: string; impactSchedule?: boolean; impactCost?: boolean
}

const code = (n: number) => 'RFI-' + String(n).padStart(4, '0')
const SELECT = `SELECT r.id, r.project_id, r.number, r.subject, r.question, r.discipline, r.location, r.impact_schedule, r.impact_cost,
  r.due_at, r.assignee_id, ua.name AS assignee_name, r.status, r.created_by, uc.name AS created_by_name, r.created_at, r.updated_at
  FROM rfis r JOIN users uc ON uc.id = r.created_by LEFT JOIN users ua ON ua.id = r.assignee_id`
const shape = <T extends { number: number }>(r: T) => ({ ...r, code: code(r.number) })

export async function createRfi(db: Db, ctx: Ctx, projectId: string, input: RfiInput) {
  return db.tx(async (q) => {
    await requireProject(q, ctx, projectId, 'rfi.create')
    if (input.assigneeId) {
      // Assignee must be a member of THIS project (or tenant admin) — no cross-tenant/cross-project assignment.
      const a = await q.query(
        `SELECT 1 FROM memberships m LEFT JOIN project_members pm ON pm.user_id = m.user_id AND pm.project_id = $3
          WHERE m.tenant_id = $1 AND m.user_id = $2 AND m.revoked_at IS NULL AND (pm.user_id IS NOT NULL OR m.role IN ('TENANT_OWNER','TENANT_ADMIN'))`,
        [ctx.tenantId, input.assigneeId, projectId])
      if (!a.rows.length) throw new AppError(422, 'ASSIGNEE_NOT_IN_PROJECT', 'O responsável tem de ser membro do projeto.')
    }
    // Serialize numbering per project.
    await q.query(`SELECT id FROM projects WHERE id = $1 AND tenant_id = $2 FOR UPDATE`, [projectId, ctx.tenantId])
    const n = (await q.query<{ n: number }>(`SELECT COALESCE(MAX(number),0)+1 AS n FROM rfis WHERE project_id=$1 AND tenant_id=$2`, [projectId, ctx.tenantId])).rows[0].n
    const [r] = (await q.query<{ id: string; number: number }>(
      `INSERT INTO rfis (tenant_id, project_id, number, subject, question, discipline, location, impact_schedule, impact_cost, due_at, assignee_id, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id, number, status`,
      [ctx.tenantId, projectId, n, input.subject, input.question, input.discipline ?? null, input.location ?? null,
       input.impactSchedule ?? false, input.impactCost ?? false, input.dueAt ?? null, input.assigneeId ?? null, ctx.userId])).rows
    await audit(q, ctx, { action: 'RFI_CREATED', entityType: 'RFI', entityId: r.id, projectId, next: { ...input, number: n } })
    return shape(r)
  })
}

export async function listRfis(db: Db, ctx: Ctx, projectId: string) {
  await requireProject(db, ctx, projectId, 'project.read')
  const { rows } = await db.query<{ number: number }>(`${SELECT} WHERE r.project_id = $1 AND r.tenant_id = $2 ORDER BY r.number DESC`, [projectId, ctx.tenantId])
  return rows.map(shape)
}

async function load(q: Db | Parameters<Parameters<Db['tx']>[0]>[0], ctx: Ctx, id: string, lock = false) {
  if (!isUuid(id)) throw notFound('RFI')
  const r = (await q.query<{ id: string; project_id: string; number: number; status: RfiStatus; created_by: string; assignee_id: string | null }>(
    `${SELECT} WHERE r.id = $1 AND r.tenant_id = $2${lock ? ' FOR UPDATE OF r' : ''}`, [id, ctx.tenantId])).rows[0]
  if (!r) throw notFound('RFI')
  return r
}

export async function getRfi(db: Db, ctx: Ctx, id: string) {
  const r = await load(db, ctx, id)
  await requireProject(db, ctx, r.project_id, 'project.read') // non-member → 404
  const responses = (await db.query(
    `SELECT x.id, x.body, x.official, x.created_at, u.name AS author_name FROM rfi_responses x JOIN users u ON u.id = x.author_id
      WHERE x.rfi_id = $1 AND x.tenant_id = $2 ORDER BY x.created_at`, [id, ctx.tenantId])).rows
  return { ...shape(r), responses, attachments: await listAttachments(db, ctx, 'RFI', id), allowed: await allowedActions(db, ctx, r) }
}

async function who(q: Parameters<typeof projectRole>[0], ctx: Ctx, r: { project_id: string; created_by: string; assignee_id: string | null }) {
  const role = await projectRole(q, ctx, r.project_id)
  const s = new Set<'author' | 'assignee' | 'pm'>()
  if (role === 'ADMIN' || role === 'PROJECT_MANAGER') s.add('pm')
  // READ_ONLY/AUDITOR never act, even if author/assignee.
  if (role && role !== 'READ_ONLY') { if (r.created_by === ctx.userId) s.add('author'); if (r.assignee_id === ctx.userId) s.add('assignee') }
  return s
}

async function allowedActions(q: Parameters<typeof projectRole>[0], ctx: Ctx, r: { status: RfiStatus; project_id: string; created_by: string; assignee_id: string | null }) {
  const me = await who(q, ctx, r)
  return RFI_ACTIONS.filter((a) => T[a].from.includes(r.status) && T[a].who.some((w) => me.has(w)))
}

export async function transitionRfi(db: Db, ctx: Ctx, id: string, action: RfiAction, text?: string) {
  return db.tx(async (q) => {
    const r = await load(q, ctx, id, true)
    await requireProject(q, ctx, r.project_id, 'project.read')
    const t = T[action]
    const me = await who(q, ctx, r)
    if (!t.who.some((w) => me.has(w))) throw forbidden('rfi.' + action)
    if (!t.from.includes(r.status)) throw new AppError(409, 'INVALID_TRANSITION', `Não é possível "${action}" um RFI em ${r.status}.`, { from: r.status })
    const txt = text?.trim()
    if (t.needs && !txt) throw new AppError(422, t.needs === 'body' ? 'ANSWER_REQUIRED' : 'REASON_REQUIRED', t.needs === 'body' ? 'A resposta é obrigatória.' : 'O motivo é obrigatório.')
    await q.query(`UPDATE rfis SET status = $1, updated_at = now() WHERE id = $2 AND tenant_id = $3`, [t.to, id, ctx.tenantId])
    if (action === 'answer') {
      await q.query(`INSERT INTO rfi_responses (tenant_id, rfi_id, body, official, author_id) VALUES ($1,$2,$3,true,$4)`, [ctx.tenantId, id, txt, ctx.userId])
    }
    await audit(q, ctx, { action: 'RFI_' + action.toUpperCase(), entityType: 'RFI', entityId: id, projectId: r.project_id,
      previous: { status: r.status }, next: { status: t.to }, reason: t.needs === 'reason' ? txt : null })
    return { id, code: code(r.number), status: t.to }
  })
}

/** Any project writer (rfi.create) may attach evidence while the RFI is not CLOSED/VOID. */
export function addRfiAttachment(deps: AttDeps, ctx: Ctx, id: string, file: { filename: string; bytes: Uint8Array }, meta: AttMeta) {
  return addAttachment(deps, ctx, 'RFI', id, file, meta, async (q) => {
    const r = await load(q as never, ctx, id, true)
    await requireProject(q, ctx, r.project_id, 'rfi.create')
    if (r.status === 'CLOSED' || r.status === 'VOID') throw new AppError(409, 'RFI_LOCKED', 'Não é possível anexar a um RFI fechado ou anulado.')
    return { projectId: r.project_id }
  })
}
